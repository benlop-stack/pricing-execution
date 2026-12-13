import type { OpportunityKind } from "../discovery/types";

export type ScenarioKind = OpportunityKind | "price_book";

/** One account × item price line, with a year of volume. Short keys keep the page payload small. */
export interface PriceRow {
  a: string; // parent account id
  s: string; // sku
  q: number; // units, last 12 months
  p: number; // current unit price
  c: number; // current unit cost
  t: number; // target price that fully resolves the opportunity (= p when there is nothing to fix)
  src: "matrix" | "contract" | "spa" | "override";
}

export interface ScenarioBase {
  id: string; // OPP-001 … or "price-book"
  key: string; // stable: the opportunity's key, or "price-book"
  kind: ScenarioKind;
  title: string;
  subtitle: string;
  /** Label for the "how much of the gap to close" lever. */
  closeLabel: string;
  closeHelp: string;
  defaults: Levers;
  /** The card's own estimate, for comparison. */
  cardLift: number | null;
  rows: PriceRow[];
  accounts: Record<string, { name: string; rep: string; segment: string; size: string }>;
  items: Record<string, { d: string; cat: string; kvi: boolean }>;
}

export type Rounding = "none" | "cent" | "99" | "95" | "05" | "10";

export interface Levers {
  /** Share of the gap between current and target price to close (0–1). */
  close: number;
  /** Across-the-board change on top, e.g. 0.03 = +3%. */
  general: number;
  /** Share of the increase applied to key value items (0–1). */
  kviShare: number;
  /** Raise prices to at least this gross margin (null = off). */
  floor: number | null;
  /** Largest increase allowed on one account × item, e.g. 0.085. */
  cap: number;
  rounding: Rounding;
  /** Expected % volume lost per 1% price increase. */
  elasticity: number;
  /** Leave contract and SPA prices alone. */
  skipLocked: boolean;
}
