import { describe, expect, it } from "vitest";
import { loadDataset } from "../src/lib/data/load";
import { discover } from "../src/lib/discovery";
import { buildScenarioBase } from "../src/lib/scenario/build";
import { priceRow, roundPrice, simulate } from "../src/lib/scenario/simulate";
import type { Levers, PriceRow } from "../src/lib/scenario/types";

const L: Levers = { close: 1, general: 0, kviShare: 1, floor: null, cap: 0.5, rounding: "none", elasticity: 0, skipLocked: true };
const row = (o: Partial<PriceRow> = {}): PriceRow => ({ a: "A", s: "S", q: 100, p: 10, c: 7, t: 11, src: "matrix", ...o });

describe("price rules", () => {
  it("rounds up to price endings", () => {
    expect(roundPrice(12.4, "99")).toBeCloseTo(12.99);
    expect(roundPrice(12.995, "99")).toBeCloseTo(13.99);
    expect(roundPrice(12.96, "95")).toBeCloseTo(13.95);
    expect(roundPrice(3.21, "99")).toBeCloseTo(3.21); // small prices only to the cent
    expect(roundPrice(3.211, "05")).toBeCloseTo(3.25);
    expect(roundPrice(3.2, "10")).toBeCloseTo(3.2);
  });

  it("closes part of the gap", () => {
    expect(priceRow(row(), false, { ...L, close: 0.5 }).newPrice).toBeCloseTo(10.5);
  });

  it("damps key items", () => {
    const r = priceRow(row(), true, { ...L, kviShare: 0.5 });
    expect(r.newPrice).toBeCloseTo(10.5);
    expect(r.flags.kvi).toBe(true);
  });

  it("raises to the margin floor, but never past the cap", () => {
    const floor = priceRow(row({ t: 10, c: 9 }), false, { ...L, floor: 0.2 }); // needs 11.25
    expect(floor.newPrice).toBeCloseTo(11.25);
    const capped = priceRow(row({ t: 10, c: 9 }), false, { ...L, floor: 0.2, cap: 0.05 });
    expect(capped.newPrice).toBeCloseTo(10.5);
    expect(capped.flags.capped).toBe(true);
  });

  it("leaves contract prices alone unless told otherwise", () => {
    expect(priceRow(row({ src: "contract" }), false, L).newPrice).toBe(10);
    expect(priceRow(row({ src: "contract" }), false, { ...L, skipLocked: false }).newPrice).toBeCloseTo(11);
  });

  it("applies volume loss", () => {
    const s = simulate({ rows: [row()], items: {} }, { ...L, elasticity: 1 }); // +10% price → −10% units
    expect(s.next.revenue).toBeCloseTo(90 * 11);
    expect(s.next.gp).toBeCloseTo(90 * 4);
  });
});

describe("scenarios on the sample data", () => {
  const data = loadDataset();
  const { opportunities } = discover(data);

  it("land near each card's estimate when the guardrails are off", () => {
    for (const o of opportunities) {
      const b = buildScenarioBase(data, o);
      const s = simulate(b, { ...b.defaults, kviShare: 1, elasticity: 0, cap: 1 });
      const lift = s.next.gp - s.base.gp;
      // Scenarios use a full year at today's prices; cards use the period since the problem started.
      expect(lift / o.projectedGpLift, o.id).toBeGreaterThan(0.75);
      expect(lift / o.projectedGpLift, o.id).toBeLessThan(1.6);
    }
  });

  it("a general increase never cuts a price or breaks the cap", () => {
    const b = buildScenarioBase(data, null);
    for (const r of b.rows) {
      const res = priceRow(r, b.items[r.s].kvi, b.defaults);
      expect(res.newPrice).toBeGreaterThanOrEqual(r.p - 1e-9);
      expect(res.change).toBeLessThanOrEqual(b.defaults.cap + 1e-9);
    }
  });
});
