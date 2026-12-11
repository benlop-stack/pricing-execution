/**
 * Runs a scenario: applies the levers to every price row and totals the result.
 * Pure and fast (~10k rows in a few ms), so it runs in the browser on every slider move.
 *
 * Order per row: gap close + general change → key-item damping → margin floor →
 * increase cap → rounding. Volume = last year's units × (1 − elasticity × % change).
 */
import type { Levers, PriceRow, Rounding, ScenarioBase } from "./types";

export function roundPrice(x: number, mode: Rounding): number {
  const up = (step: number) => Math.ceil(x / step - 1e-9) * step;
  switch (mode) {
    case "none":
      return x;
    case "cent":
      return up(0.01);
    case "05":
      return up(0.05);
    case "10":
      return up(0.1);
    case "99":
    case "95": {
      // Price endings only make sense on bigger prices; below $5 round up to the cent.
      if (x < 5) return up(0.01);
      const end = mode === "99" ? 0.99 : 0.95;
      const whole = Math.floor(x);
      return x <= whole + end + 1e-9 ? whole + end : whole + 1 + end;
    }
  }
}

export interface RowResult {
  newPrice: number;
  change: number; // fraction
  flags: { locked?: true; kvi?: true; floor?: true; capped?: true };
}

export function priceRow(r: PriceRow, kvi: boolean, L: Levers): RowResult {
  const locked = r.src === "contract" || r.src === "spa";
  if (locked && L.skipLocked) return { newPrice: r.p, change: 0, flags: { locked: true } };
  const flags: RowResult["flags"] = {};

  let raw = Math.max(0, r.t / r.p - 1) * L.close + L.general;
  if (kvi && raw > 0 && L.kviShare < 1) {
    raw *= L.kviShare;
    flags.kvi = true;
  }
  let price = r.p * (1 + raw);
  if (L.floor !== null && (price - r.c) / price < L.floor) {
    price = r.c / (1 - L.floor);
    flags.floor = true;
  }
  if (price > r.p * (1 + L.cap)) {
    price = r.p * (1 + L.cap);
    flags.capped = true;
  }
  if (Math.abs(price - r.p) > 1e-9) {
    const rounded = roundPrice(price, L.rounding);
    const limit = r.p * (1 + L.cap);
    // Rounding up must not break the cap: fall back to the cent below the limit,
    // or no change at all on prices too small to move within it.
    price = rounded <= limit + 1e-9 ? rounded : L.rounding === "none" ? limit : Math.max(r.p, Math.floor(limit * 100 + 1e-9) / 100);
  }
  return { newPrice: price, change: price / r.p - 1, flags };
}

export interface AccountResult {
  id: string;
  baseRevenue: number;
  newRevenue: number;
  baseGp: number;
  newGp: number;
  change: number; // revenue-weighted average price change
  lines: number;
  changedLines: number;
}

export const BUCKETS = [
  { label: "No change", lo: -Infinity, hi: 0.0005 },
  { label: "0–2%", lo: 0.0005, hi: 0.02 },
  { label: "2–4%", lo: 0.02, hi: 0.04 },
  { label: "4–6%", lo: 0.04, hi: 0.06 },
  { label: "6–8%", lo: 0.06, hi: 0.08 },
  { label: "8–10%", lo: 0.08, hi: 0.1 },
  { label: "10%+", lo: 0.1, hi: Infinity },
] as const;

export interface ScenarioResult {
  base: { revenue: number; gp: number };
  next: { revenue: number; gp: number };
  accountsImpacted: number;
  skusImpacted: number;
  linesChanged: number;
  lines: number;
  avgIncrease: number; // revenue-weighted, over changed lines
  guardrails: { locked: number; kvi: number; floor: number; capped: number };
  histogram: { label: string; accounts: number; revenue: number }[];
  accounts: AccountResult[];
}

export function simulate(base: Pick<ScenarioBase, "rows" | "items">, L: Levers): ScenarioResult {
  const acc = new Map<string, AccountResult>();
  const skus = new Set<string>();
  const g = { locked: 0, kvi: 0, floor: 0, capped: 0 };
  let bRev = 0, bGp = 0, nRev = 0, nGp = 0, changed = 0, chgRev = 0, chgW = 0;

  for (const r of base.rows) {
    const res = priceRow(r, base.items[r.s]?.kvi ?? false, L);
    const vol = r.q * Math.max(0, 1 - L.elasticity * Math.max(0, res.change));
    const br = r.q * r.p, bg = r.q * (r.p - r.c);
    const nr = vol * res.newPrice, ng = vol * (res.newPrice - r.c);
    bRev += br; bGp += bg; nRev += nr; nGp += ng;
    if (res.flags.locked) g.locked++;
    if (res.flags.kvi) g.kvi++;
    if (res.flags.floor) g.floor++;
    if (res.flags.capped) g.capped++;
    const isChanged = Math.abs(res.change) > 0.0005;
    if (isChanged) {
      changed++;
      skus.add(r.s);
      chgRev += br * res.change;
      chgW += br;
    }
    const a = acc.get(r.a) ?? { id: r.a, baseRevenue: 0, newRevenue: 0, baseGp: 0, newGp: 0, change: 0, lines: 0, changedLines: 0 };
    a.baseRevenue += br; a.newRevenue += nr; a.baseGp += bg; a.newGp += ng;
    a.change += br * res.change; // divided by revenue below
    a.lines++;
    if (isChanged) a.changedLines++;
    acc.set(r.a, a);
  }

  const accounts = [...acc.values()].map((a) => ({ ...a, change: a.baseRevenue ? a.change / a.baseRevenue : 0 }));
  const histogram = BUCKETS.map((b) => {
    const inB = accounts.filter((a) => a.change >= b.lo && a.change < b.hi);
    return { label: b.label, accounts: inB.length, revenue: inB.reduce((s, a) => s + a.baseRevenue, 0) };
  });

  return {
    base: { revenue: bRev, gp: bGp },
    next: { revenue: nRev, gp: nGp },
    accountsImpacted: accounts.filter((a) => a.changedLines > 0).length,
    skusImpacted: skus.size,
    linesChanged: changed,
    lines: base.rows.length,
    avgIncrease: chgW ? chgRev / chgW : 0,
    guardrails: g,
    histogram,
    accounts: accounts.sort((x, y) => y.newGp - y.baseGp - (x.newGp - x.baseGp)),
  };
}
