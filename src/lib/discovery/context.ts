import type { Customer, Dataset, InvoiceLine, Item } from "../data/types";

const DAY = 86_400_000;
export const addDays = (isoDate: string, n: number) =>
  new Date(Date.parse(isoDate + "T00:00:00Z") + n * DAY).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / DAY);

export function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
export function quantile(xs: number[], q: number): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}
export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** Lookups shared by all detectors. */
export interface Context {
  data: Dataset;
  asOf: string;
  /** First day of the trailing-12-month window. */
  windowStart: string;
  item: Map<string, Item>;
  customer: Map<string, Customer>;
  /** Ship-to → top parent account. */
  parentOf: Map<string, Customer>;
  /** Invoice lines in the trailing 12 months. */
  recent: InvoiceLine[];
}

export function buildContext(data: Dataset): Context {
  const item = new Map(data.items.map((i) => [i.sku, i]));
  const customer = new Map(data.customers.map((c) => [c.id, c]));
  const parentOf = new Map<string, Customer>();
  for (const c of data.customers) {
    let top = c;
    while (top.parentId) top = customer.get(top.parentId)!;
    parentOf.set(c.id, top);
  }
  const windowStart = addDays(data.asOf, -364);
  const recent = data.lines.filter((l) => l.date >= windowStart);
  return { data, asOf: data.asOf, windowStart, item, customer, parentOf, recent };
}

export const revenue = (ls: InvoiceLine[]) => ls.reduce((s, l) => s + l.billedPrice * l.qty, 0);
export const grossProfit = (ls: InvoiceLine[]) => ls.reduce((s, l) => s + (l.billedPrice - l.unitCost) * l.qty, 0);
export const margin = (ls: InvoiceLine[]) => {
  const r = revenue(ls);
  return r ? grossProfit(ls) / r : 0;
};
export const round = (x: number, dp = 0) => Math.round(x * 10 ** dp) / 10 ** dp;
