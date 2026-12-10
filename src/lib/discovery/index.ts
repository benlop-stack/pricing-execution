import type { Dataset } from "../data/types";
import { buildContext, grossProfit, revenue } from "./context";
import { detectCostPush } from "./cost-push";
import { detectExpiredSpas } from "./expired-spa";
import { detectOverrideLeak } from "./override-leak";
import { detectPeerOutliers } from "./peer-outlier";
import type { DiscoveryResult } from "./types";

/** Runs every detector and returns Opportunity Cards, biggest gain first. */
export function discover(data: Dataset): DiscoveryResult {
  const ctx = buildContext(data);
  const opportunities = [
    ...detectCostPush(ctx),
    ...detectPeerOutliers(ctx),
    ...detectOverrideLeak(ctx),
    ...detectExpiredSpas(ctx),
  ]
    .filter((o) => o.projectedGpLift > 0)
    .sort((a, b) => b.projectedGpLift - a.projectedGpLift)
    .map((o, i) => ({ ...o, id: `OPP-${String(i + 1).padStart(3, "0")}` }));

  return {
    asOf: ctx.asOf,
    windowStart: ctx.windowStart,
    trailingRevenue: revenue(ctx.recent),
    trailingGrossProfit: grossProfit(ctx.recent),
    opportunities,
  };
}

export * from "./types";
