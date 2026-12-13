/**
 * Cost not passed on: a supplier cost increase that did not reach customer prices.
 *
 * For each cost event (same reason + effective date), compare what the same
 * customer paid for the same SKU before and after the increase. Pass-through =
 * price increase ÷ cost increase. Contract and SPA prices are fixed, so only
 * matrix and override sales are counted as recoverable.
 */
import type { InvoiceLine } from "../data/types";
import { type Context, addDays, clamp, daysBetween, margin, round } from "./context";
import type { Opportunity } from "./types";

const BEFORE_DAYS = 120;
const MIN_AFTER_DAYS = 30;
const FULLY_PASSED = 0.85; // above this, nothing to flag
const VOLUME_ALLOWANCE = 0.05; // expected volume loss when prices go up

export function detectCostPush(ctx: Context): Opportunity[] {
  const events = new Map<string, typeof ctx.data.costChanges>();
  for (const cc of ctx.data.costChanges) {
    const k = `${cc.reason}|${cc.effectiveDate}`;
    events.set(k, [...(events.get(k) ?? []), cc]);
  }
  const vendorName = new Map(ctx.data.vendors.map((v) => [v.id, v.name]));

  const out: Opportunity[] = [];
  for (const [key, changes] of events) {
    const [reason, eff] = key.split("|");
    const daysAfter = daysBetween(eff, ctx.asOf);
    if (daysAfter < MIN_AFTER_DAYS) continue;
    const beforeStart = addDays(eff, -BEFORE_DAYS);
    if (beforeStart < ctx.data.lines[0]?.date) continue;
    const afterEnd = addDays(eff, 364);

    const costBySku = new Map(changes.map((c) => [c.sku, c]));
    const movable = (l: InvoiceLine) => l.priceSource === "matrix" || l.priceSource === "override";

    // Per customer × SKU: average unit price before and after.
    const before = new Map<string, { amt: number; qty: number }>();
    const after = new Map<string, { amt: number; qty: number }>();
    const afterLines: InvoiceLine[] = [];
    for (const l of ctx.data.lines) {
      if (!costBySku.has(l.sku)) continue;
      const k = `${l.customerId}|${l.sku}`;
      if (l.date >= beforeStart && l.date < eff && movable(l)) {
        const b = before.get(k) ?? { amt: 0, qty: 0 };
        b.amt += l.billedPrice * l.qty;
        b.qty += l.qty;
        before.set(k, b);
      } else if (l.date >= eff && l.date <= afterEnd) {
        afterLines.push(l);
        if (!movable(l)) continue;
        const a = after.get(k) ?? { amt: 0, qty: 0 };
        a.amt += l.billedPrice * l.qty;
        a.qty += l.qty;
        after.set(k, a);
      }
    }

    // Pass-through per SKU from matched customer × SKU pairs, weighted by quantity after.
    // Full pass-through = price up by the same % as cost, so gross margin % holds.
    const skuAgg = new Map<string, { got: number; needed: number }>();
    let pairs = 0;
    for (const [k, a] of after) {
      const b = before.get(k);
      if (!b) continue;
      pairs++;
      const sku = k.split("|")[1];
      const cc = costBySku.get(sku)!;
      const pBefore = b.amt / b.qty;
      const s = skuAgg.get(sku) ?? { got: 0, needed: 0 };
      s.got += (a.amt / a.qty - pBefore) * a.qty;
      s.needed += pBefore * (cc.newCost / cc.oldCost - 1) * a.qty;
      skuAgg.set(sku, s);
    }
    const tot = [...skuAgg.values()].reduce((t, s) => ({ got: t.got + s.got, needed: t.needed + s.needed }), { got: 0, needed: 0 });
    if (!tot.needed || pairs < 10) continue;
    const passThrough = clamp(tot.got / tot.needed, 0, 1.5);
    if (passThrough >= FULLY_PASSED) continue;

    // Price increase still needed on a line, as a share of today's price.
    const missingPct = (sku: string) => {
      const cc = costBySku.get(sku)!;
      const costPct = cc.newCost / cc.oldCost - 1;
      const s = skuAgg.get(sku);
      const pt = s && s.needed ? clamp(s.got / s.needed, 0, 1) : passThrough;
      return (costPct * (1 - pt)) / (1 + costPct * pt);
    };

    const annualize = 365 / Math.min(daysAfter + 1, 365);
    const recoverable = afterLines.filter(movable);
    const lost = recoverable.reduce((s, l) => s + missingPct(l.sku) * l.billedPrice * l.qty, 0);
    const recoverableRev = recoverable.reduce((s, l) => s + l.billedPrice * l.qty, 0);
    const lift = lost * annualize * (1 - VOLUME_ALLOWANCE);
    const fixedLines = afterLines.length - recoverable.length;

    const costPct = changes.reduce((s, c) => s + (c.newCost / c.oldCost - 1), 0) / changes.length;
    const beforeLines = ctx.data.lines.filter((l) => costBySku.has(l.sku) && l.date >= beforeStart && l.date < eff);
    const marginBefore = margin(beforeLines);
    const marginAfter = margin(afterLines);

    // Breakdown by vendor.
    const byVendor = new Map<string, { skus: Set<string>; costPct: number[]; lost: number; rev: number }>();
    for (const c of changes) {
      const v = byVendor.get(c.vendorId) ?? { skus: new Set(), costPct: [], lost: 0, rev: 0 };
      v.skus.add(c.sku);
      v.costPct.push(c.newCost / c.oldCost - 1);
      byVendor.set(c.vendorId, v);
    }
    for (const l of recoverable) {
      const v = byVendor.get(costBySku.get(l.sku)!.vendorId)!;
      v.lost += missingPct(l.sku) * l.billedPrice * l.qty * annualize;
      v.rev += l.billedPrice * l.qty;
    }
    const categories = [...new Set(changes.map((c) => ctx.item.get(c.sku)!.category))];
    const customers = [...new Set(recoverable.map((l) => ctx.parentOf.get(l.customerId)!.id))];

    out.push({
      id: "",
      key: `cost_push:${reason}:${eff}`,
      kind: "cost_push",
      title: `${reason}: ${pctText(costPct)} cost increase, ${pctText(passThrough, 0)} passed on`,
      scope: `${changes.length} SKUs · ${byVendor.size} vendor${byVendor.size > 1 ? "s" : ""} · ${categories.join(", ")}`,
      customerIds: customers,
      skus: changes.map((c) => c.sku),
      currentMarginPct: marginAfter,
      recommendedChangePct: recoverableRev ? (lost / recoverableRev) : 0,
      projectedGpLift: round(lift),
      confidence: round(clamp(0.6 + 0.35 * Math.min(1, pairs / 300) - (passThrough > 0.5 ? 0.1 : 0), 0, 0.95), 2),
      rationale:
        `Supplier costs rose ${pctText(costPct)} on ${fmtDate(eff)} and have been absorbed for ${daysAfter} days. ` +
        `${passThrough < 0.005 ? "None" : `Only ${pctText(passThrough, 0)}`} of the increase reached customer prices, and gross margin on these items fell from ` +
        `${pctText(marginBefore)} to ${pctText(marginAfter)}.` +
        (fixedLines ? ` ${Math.round((fixedLines / afterLines.length) * 100)}% of these sales are on contract or SPA prices and are not counted.` : ""),
      action: `Pass the remaining cost increase through to matrix prices on these SKUs; review contracts at renewal.`,
      basis: { kind: "cost_push", reason, effectiveDate: eff },
      details: {
        columns: [
          { key: "vendor", label: "Vendor" },
          { key: "skus", label: "SKUs", format: "int" },
          { key: "costPct", label: "Cost increase", format: "pct" },
          { key: "rev", label: "Sales since", format: "money" },
          { key: "lost", label: "Yearly GP gap", format: "money" },
        ],
        rows: [...byVendor]
          .map(([id, v]) => ({
            vendor: vendorName.get(id) ?? id,
            skus: v.skus.size,
            costPct: v.costPct.reduce((a, b) => a + b, 0) / v.costPct.length,
            rev: round(v.rev),
            lost: round(v.lost),
          }))
          .sort((a, b) => b.lost - a.lost),
      },
    });
  }
  return out;
}

export const pctText = (x: number, dp = 1) => `${(x * 100).toFixed(dp)}%`;
export const fmtDate = (iso: string) =>
  new Date(iso + "T00:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
