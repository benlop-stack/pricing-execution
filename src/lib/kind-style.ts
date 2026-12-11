import type { OpportunityKind } from "./discovery/types";

/** Colors per opportunity type (shared by server and client components). */
export const KIND_STYLE: Record<OpportunityKind, { bar: string; badge: string; dot: string }> = {
  cost_push: { bar: "bg-amber-500", badge: "bg-amber-50 text-amber-800 ring-amber-200", dot: "bg-amber-500" },
  peer_outlier: { bar: "bg-violet-500", badge: "bg-violet-50 text-violet-800 ring-violet-200", dot: "bg-violet-500" },
  override_leak: { bar: "bg-rose-500", badge: "bg-rose-50 text-rose-800 ring-rose-200", dot: "bg-rose-500" },
  expired_spa: { bar: "bg-sky-500", badge: "bg-sky-50 text-sky-800 ring-sky-200", dot: "bg-sky-500" },
};
