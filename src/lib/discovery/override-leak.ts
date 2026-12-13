/**
 * Rep discounting: reps who override system prices far more often than the rest.
 *
 * Leakage = (system price − billed price) × quantity on override lines over the
 * last 12 months. A rep is flagged when their override rate is at least twice
 * the median rep's. The opportunity is the leakage above what the rep would
 * have given away at the median rate; 70% is assumed recoverable with
 * discount guardrails at order entry.
 */
import type { InvoiceLine } from "../data/types";
import { type Context, clamp, margin, median, round } from "./context";
import { pctText } from "./cost-push";
import type { Opportunity } from "./types";

const RATE_MULTIPLE = 2;
const MIN_RATE = 0.08;
const RECOVERABLE = 0.7;

export function detectOverrideLeak(ctx: Context): Opportunity[] {
  const byRep = new Map<string, InvoiceLine[]>();
  for (const l of ctx.recent) byRep.set(l.repId, [...(byRep.get(l.repId) ?? []), l]);

  const stats = [...byRep].map(([repId, lines]) => {
    const overrides = lines.filter((l) => l.override);
    const leakage = overrides.reduce((s, l) => s + (l.systemPrice - l.billedPrice) * l.qty, 0);
    const discount = overrides.reduce((s, l) => s + (1 - l.billedPrice / l.systemPrice), 0) / (overrides.length || 1);
    return { repId, lines, overrides, rate: overrides.length / lines.length, leakage, discount };
  });
  const medRate = median(stats.map((s) => s.rate));
  const medMargin = median(stats.map((s) => margin(s.lines)));
  const rep = new Map(ctx.data.reps.map((r) => [r.id, r]));

  const out: Opportunity[] = [];
  for (const s of stats) {
    if (s.rate < Math.max(MIN_RATE, medRate * RATE_MULTIPLE)) continue;
    const excess = s.leakage * (1 - medRate / s.rate);
    const lift = excess * RECOVERABLE;
    const r = rep.get(s.repId);
    const repRevenue = s.lines.reduce((t, l) => t + l.billedPrice * l.qty, 0);

    const reasons = new Map<string, number>();
    for (const l of s.overrides) reasons.set(l.discountReason ?? "No reason given", (reasons.get(l.discountReason ?? "No reason given") ?? 0) + 1);
    const topReasons = [...reasons].sort((a, b) => b[1] - a[1]).slice(0, 2);

    const byCust = new Map<string, InvoiceLine[]>();
    for (const l of s.overrides) {
      const p = ctx.parentOf.get(l.customerId)!.id;
      byCust.set(p, [...(byCust.get(p) ?? []), l]);
    }
    const repMargin = margin(s.lines);

    out.push({
      id: "",
      key: `override_leak:${s.repId}`,
      kind: "override_leak",
      title: `${r?.name ?? s.repId} overrides price on ${pctText(s.rate, 0)} of lines (median rep: ${pctText(medRate, 0)})`,
      scope: `${byCust.size} accounts · ${r?.territory ?? ""} territory`,
      customerIds: [...byCust.keys()],
      skus: [],
      currentMarginPct: repMargin,
      recommendedChangePct: repRevenue ? excess / repRevenue : 0,
      projectedGpLift: round(lift),
      confidence: round(clamp(0.6 + Math.min(0.25, s.overrides.length / 2000), 0, 0.85), 2),
      rationale:
        `${s.overrides.length.toLocaleString()} manual price overrides in the last 12 months, averaging ${pctText(s.discount)} off the system price ` +
        `and giving away $${Math.round(s.leakage).toLocaleString()}. Gross margin on this rep's sales is ${pctText(repMargin)} vs ${pctText(medMargin)} for the median rep. ` +
        `Most common reasons: ${topReasons.map(([k, v]) => `${k} (${v})`).join(", ")}.`,
      action: `Set a discount limit for this rep at order entry, with manager approval above it; review the top accounts below together.`,
      basis: { kind: "override_leak", repId: s.repId },
      details: {
        columns: [
          { key: "account", label: "Account" },
          { key: "lines", label: "Overrides", format: "int" },
          { key: "discount", label: "Avg discount", format: "pct" },
          { key: "leak", label: "Given away (12 mo)", format: "money" },
        ],
        rows: [...byCust]
          .map(([id, ls]) => ({
            account: ctx.customer.get(id)!.name,
            lines: ls.length,
            discount: ls.reduce((t, l) => t + (1 - l.billedPrice / l.systemPrice), 0) / ls.length,
            leak: round(ls.reduce((t, l) => t + (l.systemPrice - l.billedPrice) * l.qty, 0)),
          }))
          .sort((a, b) => b.leak - a.leak)
          .slice(0, 15),
      },
    });
  }
  return out;
}
