/**
 * Builds the starting point of a scenario: one row per account × item bought in
 * the last 12 months, with today's price and cost and the "target" price that
 * would fully fix the opportunity. Runs on the server at build time.
 */
import type { Dataset, InvoiceLine } from "../data/types";
import { buildContext, addDays, type Context } from "../discovery/context";
import type { Opportunity } from "../discovery/types";
import type { Levers, PriceRow, ScenarioBase } from "./types";

const BASE_LEVERS: Levers = {
  close: 1,
  general: 0,
  kviShare: 1,
  floor: null,
  cap: 0.085,
  rounding: "cent",
  elasticity: 0.5,
  skipLocked: true,
};

interface Pair {
  a: string;
  s: string;
  q: number;
  rev: number;
  sys: number; // Σ system price × qty
  last: InvoiceLine;
}

/** Aggregate the last 12 months of lines into account × item pairs. */
function pairs(ctx: Context, keep: (l: InvoiceLine) => boolean = () => true): Map<string, Pair> {
  const out = new Map<string, Pair>();
  for (const l of ctx.recent) {
    if (!keep(l)) continue;
    const a = ctx.parentOf.get(l.customerId)!.id;
    const k = `${a}|${l.sku}`;
    const p = out.get(k) ?? { a, s: l.sku, q: 0, rev: 0, sys: 0, last: l };
    p.q += l.qty;
    p.rev += l.billedPrice * l.qty;
    p.sys += l.systemPrice * l.qty;
    if (l.date >= p.last.date) p.last = l;
    out.set(k, p);
  }
  return out;
}

const round4 = (x: number) => Math.round(x * 10000) / 10000;

function row(ctx: Context, p: Pair, target: number, price = p.last.billedPrice): PriceRow {
  const item = ctx.item.get(p.s)!;
  // An active SPA keeps the vendor-funded cost; otherwise today's replacement cost.
  const cost = p.last.priceSource === "spa" && p.last.unitCost < item.replacementCost ? p.last.unitCost : item.replacementCost;
  return { a: p.a, s: p.s, q: p.q, p: round4(price), c: round4(cost), t: round4(Math.max(target, 0)), src: p.last.priceSource };
}

export function buildScenarioBase(data: Dataset, opp: Opportunity | null): ScenarioBase {
  const ctx = buildContext(data);
  let rows: PriceRow[] = [];
  let meta: Pick<ScenarioBase, "kind" | "title" | "subtitle" | "closeLabel" | "closeHelp" | "defaults">;

  if (!opp) {
    rows = [...pairs(ctx).values()].map((p) => row(ctx, p, p.last.billedPrice));
    meta = {
      kind: "price_book",
      title: "General price increase",
      subtitle: "Every account and item bought in the last 12 months",
      closeLabel: "Gap closed",
      closeHelp: "Not used here: set the general increase instead.",
      defaults: { ...BASE_LEVERS, general: 0.03, kviShare: 0.5, floor: 0.2 },
    };
  } else {
    const b = opp.basis;
    switch (b.kind) {
      case "cost_push": {
        const skus = new Set(opp.skus);
        const changes = new Map(data.costChanges.filter((c) => c.reason === b.reason && c.effectiveDate === b.effectiveDate).map((c) => [c.sku, c]));
        // What each account paid for each item in the 120 days before the increase.
        const beforeStart = addDays(b.effectiveDate, -120);
        const before = new Map<string, { amt: number; q: number }>();
        for (const l of data.lines) {
          if (!skus.has(l.sku) || l.date < beforeStart || l.date >= b.effectiveDate) continue;
          const k = `${ctx.parentOf.get(l.customerId)!.id}|${l.sku}`;
          const x = before.get(k) ?? { amt: 0, q: 0 };
          x.amt += l.billedPrice * l.qty;
          x.q += l.qty;
          before.set(k, x);
        }
        rows = [...pairs(ctx, (l) => skus.has(l.sku))].map(([k, p]) => {
          const cc = changes.get(p.s)!;
          const costUp = cc.newCost / cc.oldCost;
          const bf = before.get(k);
          // Full pass-through keeps margin %: price before × the cost increase.
          const target = bf ? (bf.amt / bf.q) * costUp : p.last.billedPrice * costUp;
          return row(ctx, p, target);
        });
        meta = {
          kind: "cost_push",
          title: opp.title,
          subtitle: opp.scope,
          closeLabel: "Share of the cost increase passed on",
          closeHelp: "100% raises prices by the same % as costs, so gross margin % is back where it was.",
          defaults: { ...BASE_LEVERS, kviShare: 0.5, elasticity: 0.3 },
        };
        break;
      }
      case "peer_outlier": {
        rows = [...pairs(ctx, (l) => ctx.parentOf.get(l.customerId)!.id in b.accountFactor).values()].map((p) =>
          row(ctx, p, p.last.billedPrice * b.accountFactor[p.a]),
        );
        meta = {
          kind: "peer_outlier",
          title: opp.title,
          subtitle: opp.scope,
          closeLabel: "Share of the gap to peers closed",
          closeHelp: "100% brings each account to within 3% of the median price of similar accounts.",
          defaults: { ...BASE_LEVERS },
        };
        break;
      }
      case "override_leak": {
        // Average billed vs. system price over the year, for this rep's sales.
        rows = [...pairs(ctx, (l) => l.repId === b.repId).values()].map((p) => row(ctx, p, p.sys / p.q, p.rev / p.q));
        meta = {
          kind: "override_leak",
          title: opp.title,
          subtitle: opp.scope,
          closeLabel: "Share of the manual discount removed",
          closeHelp: "100% bills every line at the system price. A discount limit at order entry usually recovers about 70%.",
          defaults: { ...BASE_LEVERS, close: 0.7, cap: 0.15 },
        };
        break;
      }
      case "expired_spa": {
        const spas = data.spas.filter((s) => b.spaIds.includes(s.id));
        const bySpa = new Map(spas.map((s) => [`${s.customerId}|${s.sku}`, s]));
        rows = [...pairs(ctx, (l) => bySpa.has(`${ctx.parentOf.get(l.customerId)!.id}|${l.sku}`))].map(([k, p]) => {
          const spa = bySpa.get(k)!;
          const spaMargin = 1 - spa.spaCost / spa.sellPrice;
          const cost = ctx.item.get(p.s)!.replacementCost;
          // Restore the margin the SPA was designed to give, at today's cost.
          return { ...row(ctx, p, cost / (1 - spaMargin)), c: round4(cost), src: "matrix" as const };
        });
        meta = {
          kind: "expired_spa",
          title: opp.title,
          subtitle: opp.scope,
          closeLabel: "Share of the lost margin restored",
          closeHelp: "100% prices each item at the margin the SPA gave, at today's cost. Renewing the SPA with the vendor is the alternative.",
          defaults: { ...BASE_LEVERS, cap: 0.25, elasticity: 0.3 },
        };
        break;
      }
    }
  }

  const accounts: ScenarioBase["accounts"] = {};
  const items: ScenarioBase["items"] = {};
  const repName = new Map(data.reps.map((r) => [r.id, r.name]));
  for (const r of rows) {
    if (!accounts[r.a]) {
      const c = ctx.customer.get(r.a)!;
      accounts[r.a] = { name: c.name, rep: repName.get(c.repId) ?? c.repId, segment: c.segment, size: c.sizeBand };
    }
    if (!items[r.s]) {
      const i = ctx.item.get(r.s)!;
      items[r.s] = { d: i.description, cat: i.category, kvi: i.isKvi };
    }
  }
  return { id: opp?.id ?? "price-book", key: opp?.key ?? "price-book", ...meta, cardLift: opp?.projectedGpLift ?? null, rows, accounts, items };
}
