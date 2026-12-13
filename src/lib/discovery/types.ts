export type OpportunityKind = "cost_push" | "peer_outlier" | "override_leak" | "expired_spa";

export const KIND_LABEL: Record<OpportunityKind, string> = {
  cost_push: "Cost not passed on",
  peer_outlier: "Underpriced vs peers",
  override_leak: "Rep discounting",
  expired_spa: "Expired SPA",
};

/** What a scenario needs to rebuild this opportunity's price moves. */
export type ScenarioBasis =
  | { kind: "cost_push"; reason: string; effectiveDate: string }
  | { kind: "peer_outlier"; accountFactor: Record<string, number> } // price × factor = full gap closed
  | { kind: "override_leak"; repId: string }
  | { kind: "expired_spa"; spaIds: string[] };

export interface DetailTable {
  columns: { key: string; label: string; format?: "money" | "pct" | "int" | "text" | "date" }[];
  rows: Record<string, string | number>[];
}

/** An Opportunity Card: one actionable margin opportunity. */
export interface Opportunity {
  /** Display id by rank (OPP-001); changes when the ranking changes. */
  id: string;
  /** Stable id of the underlying problem, used to remember dismissals and scenario settings. */
  key: string;
  kind: OpportunityKind;
  title: string;
  /** Who and what it covers, in words, e.g. "4 accounts · HVAC Contractor, size M". */
  scope: string;
  customerIds: string[];
  skus: string[];
  /** Gross margin on the affected sales over the last 12 months (fraction). */
  currentMarginPct: number;
  /** Suggested average price change on the affected sales (fraction). */
  recommendedChangePct: number;
  /** Projected yearly gross profit gain if acted on ($). */
  projectedGpLift: number;
  /** 0–1: how sure we are that the opportunity is real and recoverable. */
  confidence: number;
  /** Plain-language reason it was flagged. */
  rationale: string;
  /** Recommended action. */
  action: string;
  details: DetailTable;
  basis: ScenarioBasis;
}

export interface DiscoveryResult {
  asOf: string;
  windowStart: string;
  trailingRevenue: number;
  trailingGrossProfit: number;
  opportunities: Opportunity[];
}
