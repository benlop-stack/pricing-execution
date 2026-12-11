/**
 * Checks the discovery engine against the problems the data generator planted
 * (data/sample/_answer_key.json). Generates the sample data first if needed.
 */
import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { loadDataset } from "../src/lib/data/load";
import { discover, type DiscoveryResult } from "../src/lib/discovery";

let result: DiscoveryResult;
let key: {
  plantedProblems: {
    copperCostNotPassedThrough: { vendors: string[]; effectiveDate: string };
    steelTariffHalfPassedThrough: { effectiveDate: string };
    peerOutlierCustomers: { customerId: string }[];
    heavyDiscountingReps: { repId: string; name: string }[];
    expiredSpasStillHonored: { spaId: string }[];
  };
};

beforeAll(() => {
  if (!existsSync("data/sample/_answer_key.json")) execSync("npx tsx scripts/generate-data.ts", { stdio: "ignore" });
  key = JSON.parse(readFileSync("data/sample/_answer_key.json", "utf8"));
  result = discover(loadDataset());
}, 60_000);

const ofKind = (k: string) => result.opportunities.filter((o) => o.kind === k);

describe("discovery engine vs planted problems", () => {
  it("finds the copper increase that was not passed on", () => {
    const card = ofKind("cost_push").find((o) => o.title.toLowerCase().includes("copper"));
    expect(card).toBeDefined();
    expect(card!.title).toMatch(/\b[0-5]% passed on/);
    expect(card!.projectedGpLift).toBeGreaterThan(50_000);
  });

  it("finds the steel tariff at about half passed on", () => {
    const card = ofKind("cost_push").find((o) => o.title.toLowerCase().includes("steel"));
    expect(card).toBeDefined();
    const pt = Number(card!.title.match(/(\d+)% passed on/)![1]);
    expect(pt).toBeGreaterThanOrEqual(35);
    expect(pt).toBeLessThanOrEqual(65);
  });

  it("does not flag cost increases that were fully passed on", () => {
    expect(ofKind("cost_push")).toHaveLength(2);
  });

  it("flags exactly the two heavy-discounting reps", () => {
    const names = ofKind("override_leak").map((o) => o.title);
    expect(names).toHaveLength(2);
    for (const r of key.plantedProblems.heavyDiscountingReps) expect(names.some((t) => t.startsWith(r.name))).toBe(true);
  });

  it("finds most underpriced accounts with few false alarms", () => {
    const planted = new Set(key.plantedProblems.peerOutlierCustomers.map((c) => c.customerId));
    const flagged = new Set(ofKind("peer_outlier").flatMap((o) => o.customerIds));
    const hits = [...flagged].filter((id) => planted.has(id)).length;
    expect(hits / planted.size).toBeGreaterThanOrEqual(0.6); // recall
    expect(hits / flagged.size).toBeGreaterThanOrEqual(0.9); // precision
  });

  it("finds every expired SPA that is still honored", () => {
    const card = ofKind("expired_spa")[0];
    const spaIds = card.details.rows.map((r) => r.spa);
    for (const s of key.plantedProblems.expiredSpasStillHonored) expect(spaIds).toContain(s.spaId);
  });

  it("projects a total gain within the 1–4% of sales range", () => {
    const total = result.opportunities.reduce((s, o) => s + o.projectedGpLift, 0);
    expect(total / result.trailingRevenue).toBeGreaterThan(0.01);
    expect(total / result.trailingRevenue).toBeLessThan(0.04);
  });
});
