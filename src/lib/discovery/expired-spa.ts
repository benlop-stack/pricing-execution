/**
 * Expired SPA: a special pricing agreement ended, the vendor stopped funding the
 * lower cost, but orders are still billed at the special price.
 *
 * Lost support = (current unit cost − SPA cost) × quantity on lines billed at
 * the SPA price after it ended, put on a yearly basis.
 */
import type { InvoiceLine } from "../data/types";
import { type Context, daysBetween, margin, round } from "./context";
import { fmtDate, pctText } from "./cost-push";
import type { Opportunity } from "./types";

export function detectExpiredSpas(ctx: Context): Opportunity[] {
  const vendorName = new Map(ctx.data.vendors.map((v) => [v.id, v.name]));
  const rows: Record<string, string | number>[] = [];
  const allLines: InvoiceLine[] = [];
  let lost = 0;
  let rev = 0;
  const customers = new Set<string>();
  const skus = new Set<string>();

  for (const spa of ctx.data.spas) {
    if (spa.endDate >= ctx.asOf) continue;
    const lines = ctx.recent.filter(
      (l) =>
        l.priceSource === "spa" &&
        l.sku === spa.sku &&
        l.date > spa.endDate &&
        ctx.parentOf.get(l.customerId)!.id === spa.customerId,
    );
    if (!lines.length) continue;
    const since = spa.endDate > ctx.windowStart ? spa.endDate : ctx.windowStart;
    const days = Math.max(30, daysBetween(since, ctx.asOf));
    const spaLost = lines.reduce((s, l) => s + (l.unitCost - spa.spaCost) * l.qty, 0) * (365 / days);
    const spaRev = lines.reduce((s, l) => s + l.billedPrice * l.qty, 0) * (365 / days);
    lost += spaLost;
    rev += spaRev;
    allLines.push(...lines);
    customers.add(spa.customerId);
    skus.add(spa.sku);
    rows.push({
      spa: spa.id,
      account: ctx.customer.get(spa.customerId)!.name,
      item: ctx.item.get(spa.sku)!.description,
      vendor: vendorName.get(spa.vendorId) ?? spa.vendorId,
      ended: spa.endDate,
      lines: lines.length,
      lost: round(spaLost),
    });
  }
  if (!rows.length) return [];
  const n = rows.length;
  const oldest = rows.reduce((m, r) => (String(r.ended) < m ? String(r.ended) : m), String(rows[0].ended));

  return [
    {
      id: "",
      key: "expired_spa",
      kind: "expired_spa",
      title: `${n} expired SPA${n > 1 ? "s are" : " is"} still being billed at the special price`,
      scope: `${customers.size} accounts · ${skus.size} SKUs`,
      customerIds: [...customers],
      skus: [...skus],
      currentMarginPct: margin(allLines),
      recommendedChangePct: rev ? lost / rev : 0,
      projectedGpLift: round(lost),
      confidence: 0.95,
      rationale:
        `These agreements ended (the oldest on ${fmtDate(oldest)}), so the vendor no longer covers the lower cost, ` +
        `but ${allLines.length} invoice lines since then were still billed at the SPA price. Gross margin on those lines is ${pctText(margin(allLines))}.`,
      action: `Ask the vendors to renew the SPAs, or move these accounts back to their normal prices.`,
      basis: { kind: "expired_spa", spaIds: rows.map((r) => String(r.spa)) },
      details: {
        columns: [
          { key: "spa", label: "SPA" },
          { key: "account", label: "Account" },
          { key: "item", label: "Item" },
          { key: "vendor", label: "Vendor" },
          { key: "ended", label: "Ended", format: "date" },
          { key: "lines", label: "Lines since", format: "int" },
          { key: "lost", label: "Yearly lost support", format: "money" },
        ],
        rows: rows.sort((a, b) => Number(b.lost) - Number(a.lost)),
      },
    },
  ];
}
