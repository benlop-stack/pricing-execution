/**
 * Underpriced vs peers: accounts paying much less than similar accounts.
 *
 * Peers = same segment and size band. Each account's price index is what it
 * paid ÷ list price over the last 12 months (SPA sales excluded). Accounts more
 * than 6% below their peer median are flagged; the suggested move brings them
 * to within 3% of the median, capped at 8.5% in one step.
 */
import type { InvoiceLine } from "../data/types";
import { type Context, addDays, clamp, margin, median, round } from "./context";
import { pctText } from "./cost-push";
import type { Opportunity } from "./types";

const range = (xs: number[]) => {
  const lo = pctText(Math.min(...xs), 0);
  const hi = pctText(Math.max(...xs), 0);
  return lo === hi ? lo : `${lo}–${hi}`;
};

const FLAG_GAP = 0.06;
const TARGET_GAP = 0.03;
const MAX_STEP = 0.085;
const VOLUME_ALLOWANCE = 0.1;
const MIN_PEERS = 4;

interface Account {
  id: string;
  name: string;
  segment: string;
  sizeBand: string;
  priceLevel: string;
  contract: boolean;
  repId: string;
  lines: InvoiceLine[];
  revenue: number;
  listValue: number;
  index: number;
  recentShare: number; // last 3 months' revenue vs. the 12-month average pace
}

export function detectPeerOutliers(ctx: Context): Opportunity[] {
  const byParent = new Map<string, InvoiceLine[]>();
  for (const l of ctx.recent) {
    if (l.priceSource === "spa") continue;
    const p = ctx.parentOf.get(l.customerId)!.id;
    byParent.set(p, [...(byParent.get(p) ?? []), l]);
  }
  const last3Start = addDays(ctx.asOf, -90);
  const accounts: Account[] = [];
  for (const [id, lines] of byParent) {
    const c = ctx.customer.get(id)!;
    const revenue = lines.reduce((s, l) => s + l.billedPrice * l.qty, 0);
    const listValue = lines.reduce((s, l) => s + l.listPrice * l.qty, 0);
    if (!listValue || lines.length < 20) continue;
    const rev3 = lines.filter((l) => l.date >= last3Start).reduce((s, l) => s + l.billedPrice * l.qty, 0);
    accounts.push({
      id,
      name: c.name,
      segment: c.segment,
      sizeBand: c.sizeBand,
      priceLevel: c.priceLevel,
      contract: c.contractStatus !== "none",
      repId: c.repId,
      lines,
      revenue,
      listValue,
      index: revenue / listValue,
      recentShare: rev3 / (revenue / 4),
    });
  }

  const cohorts = new Map<string, Account[]>();
  for (const a of accounts) {
    const k = `${a.segment}|${a.sizeBand}`;
    cohorts.set(k, [...(cohorts.get(k) ?? []), a]);
  }
  const repName = new Map(ctx.data.reps.map((r) => [r.id, r.name]));
  const sizeName: Record<string, string> = { S: "small", M: "mid-size", L: "large", XL: "national" };

  const out: Opportunity[] = [];
  for (const [key, members] of cohorts) {
    if (members.length < MIN_PEERS) continue;
    const med = median(members.map((m) => m.index));
    const flagged = members
      .map((a) => ({ a, gap: 1 - a.index / med }))
      .filter((x) => x.gap >= FLAG_GAP)
      .map(({ a, gap }) => {
        const increase = Math.min((med * (1 - TARGET_GAP)) / a.index - 1, MAX_STEP);
        return { a, gap, increase, lift: a.revenue * increase * (1 - VOLUME_ALLOWANCE) };
      });
    if (!flagged.length) continue;

    const [segment, size] = key.split("|");
    const peers = members.filter((m) => !flagged.some((f) => f.a.id === m.id));
    const modeLevel = (xs: Account[]) => {
      const n = new Map<string, number>();
      for (const x of xs) n.set(x.priceLevel, (n.get(x.priceLevel) ?? 0) + 1);
      return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
    };
    const peerLevel = modeLevel(peers);
    const flaggedLevel = modeLevel(flagged.map((f) => f.a));
    const rev = flagged.reduce((s, f) => s + f.a.revenue, 0);
    const lift = flagged.reduce((s, f) => s + f.lift, 0);
    const contractShare = flagged.filter((f) => f.a.contract).length / flagged.length;
    const atRisk = flagged.filter((f) => f.a.recentShare < 0.6).length;
    const gaps = flagged.map((f) => f.gap);
    const n = flagged.length;

    out.push({
      id: "",
      key: `peer_outlier:${segment}:${size}`,
      kind: "peer_outlier",
      title: `${n} ${segment} account${n > 1 ? "s" : ""} (${sizeName[size] ?? size}) priced ${range(gaps)} below peers`,
      scope: `${n} of ${members.length} accounts · ${segment}, size ${size}`,
      customerIds: flagged.map((f) => f.a.id),
      skus: [],
      currentMarginPct: margin(flagged.flatMap((f) => f.a.lines)),
      recommendedChangePct: rev ? flagged.reduce((s, f) => s + f.a.revenue * f.increase, 0) / rev : 0,
      projectedGpLift: round(lift),
      confidence: round(clamp(0.7 + (members.length >= 8 ? 0.1 : 0) - 0.2 * contractShare - 0.1 * (atRisk / n), 0.3, 0.9), 2),
      rationale:
        `Compared with list price, ${n > 1 ? "these accounts pay" : "this account pays"} ${range(gaps)} less than the median ` +
        `${segment} account of the same size (${members.length} accounts compared). ` +
        (flaggedLevel && peerLevel && flaggedLevel !== peerLevel
          ? `${n > 1 ? "Most sit" : "It sits"} on price level ${flaggedLevel}, while peers are on ${peerLevel}. `
          : "") +
        (contractShare ? `${Math.round(contractShare * n)} ${contractShare * n > 1 ? "are" : "is"} on contract pricing. ` : "") +
        (atRisk ? `${atRisk} ${atRisk > 1 ? "have" : "has"} bought much less in the last 3 months: handle with care.` : ""),
      action: `Move these accounts to within 3% of the peer median (at most +${pctText(MAX_STEP)} at a time), starting with non-contract accounts.`,
      basis: { kind: "peer_outlier", accountFactor: Object.fromEntries(flagged.map((f) => [f.a.id, (med * (1 - TARGET_GAP)) / f.a.index])) },
      details: {
        columns: [
          { key: "account", label: "Account" },
          { key: "rep", label: "Rep" },
          { key: "level", label: "Price level" },
          { key: "gap", label: "Below peers", format: "pct" },
          { key: "revenue", label: "12-month sales", format: "money" },
          { key: "increase", label: "Suggested increase", format: "pct" },
          { key: "lift", label: "Yearly GP gain", format: "money" },
        ],
        rows: flagged
          .sort((x, y) => y.lift - x.lift)
          .map((f) => ({
            account: f.a.name + (f.a.contract ? " (contract)" : ""),
            rep: repName.get(f.a.repId) ?? f.a.repId,
            level: `${f.a.priceLevel} (peers ${peerLevel})`,
            gap: f.gap,
            revenue: round(f.a.revenue),
            increase: f.increase,
            lift: round(f.lift),
          })),
      },
    });
  }
  return out;
}
