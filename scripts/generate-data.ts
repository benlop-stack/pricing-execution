/**
 * Generates a realistic, fictional electrical + HVAC distributor dataset.
 *
 *   npx tsx scripts/generate-data.ts [--seed 42] [--out data/sample]
 *
 * Output: one CSV per table in the canonical schema, plus `_answer_key.json`
 * listing the margin problems planted in the data so the discovery engine
 * can be checked against them:
 *   - supplier cost increases that were never passed on to list prices
 *   - a steel tariff that was only half passed on
 *   - customers on a price level far too generous for their size (peer outliers)
 *   - two reps who discount far more than the rest
 *   - SPAs that expired but are still being honored at order entry
 *
 * The same seed always produces the same data.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { faker } from "@faker-js/faker";

// ------------------------------------------------------------------ setup

const args = process.argv.slice(2);
const arg = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const SEED = Number(arg("seed", "42"));
const OUT = arg("out", "data/sample");

/** Seeded PRNG (mulberry32) so every run is reproducible. */
function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(SEED);
faker.seed(SEED);

const between = (lo: number, hi: number) => lo + rand() * (hi - lo);
const int = (lo: number, hi: number) => Math.floor(between(lo, hi + 1));
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)];
const chance = (p: number) => rand() < p;
const round = (x: number, dp = 2) => Math.round(x * 10 ** dp) / 10 ** dp;
function weighted<T>(pairs: [T, number][]): T {
  const total = pairs.reduce((s, [, w]) => s + w, 0);
  let r = rand() * total;
  for (const [v, w] of pairs) if ((r -= w) <= 0) return v;
  return pairs[pairs.length - 1][0];
}
/** Normal-ish noise via the sum of uniforms. */
const noise = (sd: number) => ((rand() + rand() + rand() + rand() - 2) / 0.577) * sd;

const START = new Date("2024-12-01T00:00:00Z");
const END = new Date("2026-11-30T00:00:00Z");
const DAY = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY);
const monthsBeforeEnd = (m: number) => {
  const d = new Date(END);
  d.setUTCMonth(d.getUTCMonth() - m);
  return d;
};

// ------------------------------------------------------------------ catalog definition

type Uom = "EA" | "BX" | "CS" | "FT" | "RL" | "LB";
interface Family {
  name: string; // product noun
  variants: string[]; // sizes / ratings
  baseCost: [number, number]; // unit cost range for the "better" tier
  uom: Uom;
  packs?: number[]; // pack-size variants (each, box of N...)
  commodity?: "copper" | "steel" | "aluminum" | "resin" | "refrigerant";
  visible?: boolean; // contractors know this price by heart (KVI candidate)
}
interface Category {
  name: string;
  division: "Electrical" | "HVAC";
  subcategories: Record<string, Family[]>;
}

const CATALOG: Category[] = [
  {
    name: "Wire & Cable",
    division: "Electrical",
    subcategories: {
      "Building Wire": [
        { name: "THHN Copper Wire 500ft", variants: ["14 AWG", "12 AWG", "10 AWG", "8 AWG", "6 AWG"], baseCost: [38, 210], uom: "RL", commodity: "copper", visible: true },
        { name: "Romex NM-B Cable 250ft", variants: ["14/2", "12/2", "12/3", "10/2", "10/3"], baseCost: [55, 190], uom: "RL", commodity: "copper", visible: true },
      ],
      "Flexible Cord": [
        { name: "SOOW Portable Cord per ft", variants: ["16/3", "14/3", "12/3", "10/4"], baseCost: [0.55, 2.4], uom: "FT", commodity: "copper" },
      ],
      "MC Cable": [
        { name: "MC Armored Cable 250ft", variants: ["14/2", "12/2", "12/3", "10/2"], baseCost: [95, 260], uom: "RL", commodity: "copper", visible: true },
      ],
    },
  },
  {
    name: "Conduit & Fittings",
    division: "Electrical",
    subcategories: {
      "EMT Conduit": [
        { name: "EMT Conduit 10ft", variants: ['1/2"', '3/4"', '1"', '1-1/4"', '2"'], baseCost: [5.2, 24], uom: "EA", commodity: "steel", visible: true },
      ],
      "PVC Conduit": [
        { name: "Sch 40 PVC Conduit 10ft", variants: ['1/2"', '3/4"', '1"', '2"'], baseCost: [2.8, 11], uom: "EA", commodity: "resin" },
      ],
      Fittings: [
        { name: "EMT Set-Screw Coupling", variants: ['1/2"', '3/4"', '1"', '2"'], baseCost: [0.35, 2.1], uom: "EA", packs: [1, 25, 100], commodity: "steel" },
        { name: "EMT Compression Connector", variants: ['1/2"', '3/4"', '1"', '2"'], baseCost: [0.45, 2.8], uom: "EA", packs: [1, 25, 100], commodity: "steel" },
        { name: "One-Hole Strap", variants: ['1/2"', '3/4"', '1"'], baseCost: [0.08, 0.3], uom: "EA", packs: [1, 100], commodity: "steel" },
      ],
    },
  },
  {
    name: "Wiring Devices",
    division: "Electrical",
    subcategories: {
      Receptacles: [
        { name: "Duplex Receptacle 15A", variants: ["White", "Ivory", "Gray"], baseCost: [0.75, 1.2], uom: "EA", packs: [1, 10, 100], visible: true },
        { name: "GFCI Receptacle", variants: ["15A White", "20A White", "20A Weather-Resistant"], baseCost: [11, 19], uom: "EA", packs: [1, 10], visible: true },
        { name: "USB Combo Receptacle", variants: ["Type A/C White", "Type A/C Black"], baseCost: [15, 21], uom: "EA" },
      ],
      Switches: [
        { name: "Single-Pole Toggle Switch", variants: ["White", "Ivory"], baseCost: [0.6, 0.9], uom: "EA", packs: [1, 10, 100] },
        { name: "Decorator Dimmer", variants: ["LED 150W", "LED 300W", "3-Way"], baseCost: [14, 28], uom: "EA" },
        { name: "Occupancy Sensor Switch", variants: ["PIR", "Dual-Tech"], baseCost: [22, 48], uom: "EA" },
      ],
      "Wall Plates": [
        { name: "Nylon Wall Plate", variants: ["1-Gang Duplex", "1-Gang Decorator", "2-Gang Decorator"], baseCost: [0.35, 0.9], uom: "EA", packs: [1, 25] },
      ],
    },
  },
  {
    name: "Breakers & Load Centers",
    division: "Electrical",
    subcategories: {
      Breakers: [
        { name: "Plug-On Breaker 1-Pole", variants: ["15A", "20A", "30A"], baseCost: [5.5, 8], uom: "EA", visible: true },
        { name: "Plug-On Breaker 2-Pole", variants: ["20A", "30A", "40A", "50A", "60A"], baseCost: [12, 26], uom: "EA", visible: true },
        { name: "AFCI/GFCI Dual-Function Breaker", variants: ["15A", "20A"], baseCost: [42, 55], uom: "EA" },
      ],
      "Load Centers": [
        { name: "Main Breaker Load Center", variants: ["100A 20-Space", "200A 30-Space", "200A 40-Space"], baseCost: [95, 260], uom: "EA", commodity: "steel" },
      ],
      Disconnects: [
        { name: "Non-Fused AC Disconnect", variants: ["30A", "60A"], baseCost: [9, 18], uom: "EA", commodity: "steel" },
      ],
    },
  },
  {
    name: "Lighting",
    division: "Electrical",
    subcategories: {
      "LED Lamps": [
        { name: "LED A19 Lamp", variants: ["60W Eq 2700K", "60W Eq 4000K", "100W Eq 3000K"], baseCost: [1.1, 2.6], uom: "EA", packs: [1, 4, 24] },
        { name: "LED T8 Tube 4ft", variants: ["3500K", "4000K", "5000K"], baseCost: [3.2, 4.5], uom: "EA", packs: [1, 25] },
      ],
      Fixtures: [
        { name: "LED Wafer Downlight", variants: ['4"', '6"'], baseCost: [7, 11], uom: "EA", packs: [1, 12], visible: true },
        { name: "LED Flat Panel 2x4", variants: ["40W", "50W"], baseCost: [38, 52], uom: "EA" },
        { name: "LED High Bay", variants: ["150W", "240W"], baseCost: [85, 140], uom: "EA" },
        { name: "LED Wall Pack", variants: ["30W", "60W", "90W"], baseCost: [42, 88], uom: "EA", commodity: "aluminum" },
      ],
    },
  },
  {
    name: "Boxes & Enclosures",
    division: "Electrical",
    subcategories: {
      "Metal Boxes": [
        { name: "4in Square Box", variants: ['1-1/2" Deep', '2-1/8" Deep'], baseCost: [1.4, 2.6], uom: "EA", packs: [1, 25], commodity: "steel" },
      ],
      "Nonmetallic Boxes": [
        { name: "Old-Work Switch Box", variants: ["1-Gang", "2-Gang", "3-Gang"], baseCost: [0.7, 2.2], uom: "EA", packs: [1, 50], commodity: "resin" },
      ],
      Enclosures: [
        { name: "NEMA 4X Junction Enclosure", variants: ['6x6x4"', '8x8x4"', '12x10x6"'], baseCost: [22, 68], uom: "EA", commodity: "resin" },
      ],
    },
  },
  {
    name: "Copper Tube & Line Sets",
    division: "HVAC",
    subcategories: {
      "Line Sets": [
        { name: "Mini-Split Line Set 25ft", variants: ['1/4x3/8"', '1/4x1/2"', '3/8x5/8"'], baseCost: [48, 92], uom: "EA", commodity: "copper", visible: true },
        { name: "Insulated Line Set 50ft", variants: ['3/8x3/4"', '3/8x7/8"'], baseCost: [135, 210], uom: "EA", commodity: "copper", visible: true },
      ],
      "ACR Copper Tube": [
        { name: "ACR Soft Copper Coil 50ft", variants: ['1/4"', '3/8"', '1/2"', '5/8"', '3/4"'], baseCost: [38, 165], uom: "RL", commodity: "copper", visible: true },
      ],
      "Copper Fittings": [
        { name: "Copper 90 Elbow", variants: ['3/8"', '1/2"', '5/8"', '7/8"'], baseCost: [0.9, 4.2], uom: "EA", packs: [1, 10, 50], commodity: "copper" },
        { name: "Copper Coupling", variants: ['3/8"', '1/2"', '5/8"', '7/8"'], baseCost: [0.6, 2.8], uom: "EA", packs: [1, 10, 50], commodity: "copper" },
      ],
    },
  },
  {
    name: "Ductwork & Fittings",
    division: "HVAC",
    subcategories: {
      "Round Duct": [
        { name: "Galvanized Round Pipe 5ft", variants: ['6"', '8"', '10"', '12"'], baseCost: [6.5, 16], uom: "EA", commodity: "steel" },
        { name: "Insulated Flex Duct 25ft", variants: ['6" R6', '8" R6', '10" R8'], baseCost: [28, 62], uom: "EA", commodity: "aluminum" },
      ],
      "Duct Fittings": [
        { name: "Adjustable Elbow 90", variants: ['6"', '8"', '10"'], baseCost: [3.4, 7.5], uom: "EA", commodity: "steel" },
        { name: "Starting Collar", variants: ['6"', '8"', '10"'], baseCost: [1.6, 3.1], uom: "EA", packs: [1, 25], commodity: "steel" },
      ],
      "Grilles & Registers": [
        { name: "Floor Register", variants: ['4x10"', '4x12"', '6x10"'], baseCost: [3.2, 6], uom: "EA", packs: [1, 10] },
        { name: "Return Air Grille", variants: ['14x14"', '20x20"', '24x24"'], baseCost: [8, 19], uom: "EA" },
      ],
    },
  },
  {
    name: "Controls & Thermostats",
    division: "HVAC",
    subcategories: {
      Thermostats: [
        { name: "Programmable Thermostat", variants: ["1H/1C", "2H/2C", "Heat Pump 3H/2C"], baseCost: [24, 58], uom: "EA", visible: true },
        { name: "Wi-Fi Smart Thermostat", variants: ["Standard", "Pro with Sensor"], baseCost: [72, 128], uom: "EA", visible: true },
      ],
      "Controls & Relays": [
        { name: "Fan Center Relay", variants: ["24V SPDT", "24V DPDT"], baseCost: [11, 18], uom: "EA" },
        { name: "Contactor 2-Pole", variants: ["30A", "40A"], baseCost: [8, 13], uom: "EA" },
        { name: "Run Capacitor Dual", variants: ["35/5 MFD", "40/5 MFD", "45/5 MFD"], baseCost: [7, 11], uom: "EA", visible: true },
      ],
    },
  },
  {
    name: "Motors & Fans",
    division: "HVAC",
    subcategories: {
      "Condenser Fan Motors": [
        { name: "Condenser Fan Motor 1075RPM", variants: ["1/6 HP", "1/4 HP", "1/3 HP"], baseCost: [48, 82], uom: "EA", commodity: "copper" },
      ],
      "Blower Motors": [
        { name: "Direct-Drive Blower Motor", variants: ["1/3 HP", "1/2 HP", "3/4 HP"], baseCost: [72, 125], uom: "EA", commodity: "copper" },
        { name: "ECM Blower Motor", variants: ["1/2 HP", "3/4 HP", "1 HP"], baseCost: [260, 390], uom: "EA", commodity: "copper" },
      ],
      "Exhaust Fans": [
        { name: "Bath Exhaust Fan", variants: ["80 CFM", "110 CFM", "110 CFM with Light"], baseCost: [28, 64], uom: "EA" },
      ],
    },
  },
  {
    name: "Filters",
    division: "HVAC",
    subcategories: {
      "Pleated Filters": [
        { name: "Pleated Filter MERV 8", variants: ['16x25x1"', '20x20x1"', '20x25x1"', '16x25x2"'], baseCost: [2.1, 4.4], uom: "EA", packs: [1, 12] },
        { name: "Pleated Filter MERV 13", variants: ['16x25x1"', '20x25x1"', '20x25x4"'], baseCost: [5.5, 16], uom: "EA", packs: [1, 6] },
      ],
    },
  },
  {
    name: "Refrigerants & Chemicals",
    division: "HVAC",
    subcategories: {
      Refrigerants: [
        { name: "R-454B Refrigerant Cylinder", variants: ["20 lb", "25 lb"], baseCost: [210, 265], uom: "EA", commodity: "refrigerant", visible: true },
        { name: "R-410A Refrigerant Cylinder", variants: ["25 lb"], baseCost: [180, 180], uom: "EA", commodity: "refrigerant", visible: true },
      ],
      "Coil Cleaners": [
        { name: "Foaming Coil Cleaner 1gal", variants: ["Alkaline", "Acid", "No-Rinse"], baseCost: [9, 15], uom: "EA", packs: [1, 4] },
      ],
      Sealants: [
        { name: "Duct Mastic Sealant", variants: ["1 gal", "2 gal"], baseCost: [8, 14], uom: "EA" },
        { name: "Foil Tape 2.5in x 60yd", variants: ["Standard", "UL 181"], baseCost: [5, 9], uom: "RL", packs: [1, 12] },
      ],
    },
  },
];

// Fictional vendors and brands (no real companies).
const VENDORS = [
  { id: "V-1001", name: "Ardent Wire & Cable", brands: ["Ardent", "Ardent Pro"], cats: ["Wire & Cable"] },
  { id: "V-1002", name: "Coppermark Industries", brands: ["Coppermark"], cats: ["Wire & Cable", "Copper Tube & Line Sets"] },
  { id: "V-1003", name: "Keystone Conduit Co.", brands: ["Keystone", "Keystone Elite"], cats: ["Conduit & Fittings", "Boxes & Enclosures"] },
  { id: "V-1004", name: "Ridgeway Fittings", brands: ["Ridgeway"], cats: ["Conduit & Fittings"] },
  { id: "V-1005", name: "Brightline Devices", brands: ["Brightline", "Brightline Designer"], cats: ["Wiring Devices"] },
  { id: "V-1006", name: "Halvorsen Electric", brands: ["Halvorsen"], cats: ["Wiring Devices", "Breakers & Load Centers"] },
  { id: "V-1007", name: "Summit Power Distribution", brands: ["Summit", "Summit Max"], cats: ["Breakers & Load Centers"] },
  { id: "V-1008", name: "Lumora Lighting", brands: ["Lumora", "Lumora Arc"], cats: ["Lighting"] },
  { id: "V-1009", name: "Northfield Luminaires", brands: ["Northfield"], cats: ["Lighting"] },
  { id: "V-1010", name: "Granite Enclosures", brands: ["Granite"], cats: ["Boxes & Enclosures"] },
  { id: "V-1011", name: "Tidewater Copper Products", brands: ["Tidewater", "Tidewater Pro"], cats: ["Copper Tube & Line Sets"] },
  { id: "V-1012", name: "Polar Line Supply", brands: ["PolarLine"], cats: ["Copper Tube & Line Sets"] },
  { id: "V-1013", name: "Meridian Sheet Metal", brands: ["Meridian"], cats: ["Ductwork & Fittings"] },
  { id: "V-1014", name: "AirPath Products", brands: ["AirPath", "AirPath Select"], cats: ["Ductwork & Fittings"] },
  { id: "V-1015", name: "Thermiq Controls", brands: ["Thermiq", "Thermiq Connect"], cats: ["Controls & Thermostats"] },
  { id: "V-1016", name: "Relaytech", brands: ["Relaytech"], cats: ["Controls & Thermostats"] },
  { id: "V-1017", name: "Vortec Motors", brands: ["Vortec", "Vortec EC"], cats: ["Motors & Fans"] },
  { id: "V-1018", name: "Breezeway Ventilation", brands: ["Breezeway"], cats: ["Motors & Fans"] },
  { id: "V-1019", name: "ClearFlow Filtration", brands: ["ClearFlow", "ClearFlow HE"], cats: ["Filters"] },
  { id: "V-1020", name: "Frostline Chemicals", brands: ["Frostline"], cats: ["Refrigerants & Chemicals"] },
  { id: "V-1021", name: "Sealwell Products", brands: ["Sealwell"], cats: ["Refrigerants & Chemicals"] },
];
const PRIVATE_LABEL = "TradeSource"; // the distributor's own brand

const TIERS = [
  { tier: "good", costMult: 0.78 },
  { tier: "better", costMult: 1.0 },
  { tier: "best", costMult: 1.32 },
] as const;

// ------------------------------------------------------------------ items

interface Item {
  sku: string;
  description: string;
  category: string;
  subcategory: string;
  division: string;
  brand: string;
  tier: string;
  uom: string;
  packQty: number;
  vendorId: string;
  listPrice: number; // current list
  standardCost: number;
  replacementCost: number; // current landed cost
  velocityCode: string;
  isKvi: boolean;
  commodityTag: string;
  // generation-only
  familyKey: string;
  baseCostAtStart: number;
}
const items: Item[] = [];
const anchors: { anchorSku: string; linkedSku: string; relationship: string; ratio: number }[] = [];
let skuSeq = 100000;

for (const cat of CATALOG) {
  const catVendors = VENDORS.filter((v) => v.cats.includes(cat.name));
  for (const [sub, families] of Object.entries(cat.subcategories)) {
    for (const fam of families) {
      fam.variants.forEach((variant, vi) => {
        // Cost scales along the variant list (bigger size → higher cost).
        const t = fam.variants.length === 1 ? 0 : vi / (fam.variants.length - 1);
        const betterCost = fam.baseCost[0] + (fam.baseCost[1] - fam.baseCost[0]) * t;
        const familyKey = `${fam.name}|${variant}`;
        const velocity = fam.visible ? weighted([["A", 5], ["B", 3], ["C", 1]]) : weighted([["A", 1], ["B", 3], ["C", 4], ["D", 3]]);
        // List margin: visible items run thinner, long-tail items carry more.
        const listMargin = { A: 0.36, B: 0.42, C: 0.48, D: 0.54 }[velocity]! + noise(0.02);

        const tierSkus: Record<string, string> = {};
        const tierVendors = TIERS.map(() => pick(catVendors));
        const tiers: { tier: string; costMult: number; brand: string; vendorId: string }[] = TIERS.map((tr, i) => ({
          ...tr,
          vendorId: tierVendors[i].id,
          brand: tr.tier === "best" ? tierVendors[i].brands[tierVendors[i].brands.length - 1] : tierVendors[i].brands[0],
        }));
        // About 40% of families also have a private-label option.
        if (chance(0.4)) tiers.push({ tier: "private_label", costMult: 0.68, brand: PRIVATE_LABEL, vendorId: tierVendors[0].id });

        for (const tr of tiers) {
          const packs = fam.packs ?? [1];
          let eachSku = "";
          for (const pack of packs) {
            // Packs get a per-unit discount.
            const packDisc = pack === 1 ? 1 : pack <= 12 ? 0.95 : pack <= 50 ? 0.9 : 0.86;
            const cost = round(betterCost * tr.costMult * pack * packDisc * (1 + noise(0.03)), 2);
            const tierMargin = tr.tier === "private_label" ? listMargin + 0.08 : listMargin;
            const list = round(cost / (1 - tierMargin), 2);
            const sku = `${cat.division === "HVAC" ? "H" : "E"}${skuSeq++}`;
            const uom = pack === 1 ? fam.uom : pack <= 12 ? "BX" : "CS";
            const desc = `${tr.brand} ${fam.name} ${variant}${pack > 1 ? ` (${uom} of ${pack})` : ""}`;
            items.push({
              sku,
              description: desc,
              category: cat.name,
              subcategory: sub,
              division: cat.division,
              brand: tr.brand,
              tier: tr.tier,
              uom,
              packQty: pack,
              vendorId: tr.vendorId,
              listPrice: list,
              standardCost: cost,
              replacementCost: cost,
              velocityCode: pack > 1 ? (velocity === "A" ? "B" : velocity) : velocity,
              isKvi: !!fam.visible && velocity === "A" && pack === 1 && tr.tier !== "best",
              commodityTag: fam.commodity ?? "",
              familyKey,
              baseCostAtStart: cost,
            });
            if (pack === 1) {
              eachSku = sku;
              tierSkus[tr.tier] = sku;
            } else if (eachSku) {
              anchors.push({ anchorSku: eachSku, linkedSku: sku, relationship: "pack", ratio: round(pack * packDisc, 4) });
            }
          }
        }
        // Good-better-best ladder anchored on "better".
        const anchor = tierSkus.better;
        for (const [tier, sku] of Object.entries(tierSkus)) {
          if (tier === "better" || !anchor) continue;
          const a = items.find((i) => i.sku === anchor)!;
          const b = items.find((i) => i.sku === sku)!;
          anchors.push({
            anchorSku: anchor,
            linkedSku: sku,
            relationship: tier === "private_label" ? "private_label" : "gbb",
            ratio: round(b.listPrice / a.listPrice, 4),
          });
        }
      });
    }
  }
}

// Pad the catalog toward ~2,000 SKUs with long-tail regional brand duplicates
// (distributors carry multiple lines of the same product).
const baseCount = items.length;
let pad = 0;
while (items.length < 2000 && pad < baseCount * 3) {
  const src = items[pad % baseCount];
  pad++;
  if (src.tier === "private_label" || src.packQty > 1) continue;
  const vendor = pick(VENDORS.filter((v) => v.cats.includes(src.category)));
  const brand = pick(vendor.brands);
  if (brand === src.brand) continue;
  const cost = round(src.standardCost * between(0.92, 1.12), 2);
  const list = round(cost / (1 - between(0.45, 0.58)), 2);
  items.push({
    ...src,
    sku: `${src.division === "HVAC" ? "H" : "E"}${skuSeq++}`,
    description: src.description.replace(src.brand, brand),
    brand,
    vendorId: vendor.id,
    standardCost: cost,
    replacementCost: cost,
    baseCostAtStart: cost,
    listPrice: list,
    velocityCode: weighted([["C", 2], ["D", 3]]),
    isKvi: false,
  });
}
const itemBySku = new Map(items.map((i) => [i.sku, i]));

// ------------------------------------------------------------------ cost changes (planted)

interface CostChange { id: string; sku: string; vendorId: string; oldCost: number; newCost: number; effectiveDate: string; reason: string; passedThrough: number }
const costChanges: CostChange[] = [];
let ccSeq = 1;
/** For invoice generation: per SKU, ordered list of {date, costFactor, listFactor}. */
const priceEvents = new Map<string, { date: Date; costMult: number; listMult: number }[]>();

function applyCostEvent(filter: (i: Item) => boolean, pctUp: [number, number], when: Date, reason: string, passThrough: number) {
  const touched: string[] = [];
  const vendorPct = new Map<string, number>();
  for (const it of items.filter(filter)) {
    const vp = vendorPct.get(it.vendorId) ?? between(pctUp[0], pctUp[1]);
    vendorPct.set(it.vendorId, vp);
    const p = vp + noise(0.004);
    const old = it.replacementCost;
    const nu = round(old * (1 + p), 2);
    costChanges.push({ id: `CC-${ccSeq++}`, sku: it.sku, vendorId: it.vendorId, oldCost: old, newCost: nu, effectiveDate: iso(when), reason, passedThrough: passThrough });
    it.replacementCost = nu;
    it.standardCost = nu;
    const listMult = 1 + p * passThrough;
    it.listPrice = round(it.listPrice * listMult, 2);
    const ev = priceEvents.get(it.sku) ?? [];
    ev.push({ date: when, costMult: 1 + p, listMult });
    priceEvents.set(it.sku, ev);
    touched.push(it.sku);
  }
  return { touched, vendorPct: Object.fromEntries([...vendorPct].map(([k, v]) => [k, round(v, 4)])) };
}

// Normal annual supplier increases, fully passed through (healthy baseline).
const routine = applyCostEvent(
  (i) => !i.commodityTag || i.commodityTag === "resin",
  [0.025, 0.045],
  new Date("2025-03-01T00:00:00Z"),
  "Annual supplier price increase",
  1.0,
);
// Refrigerant transition increase, passed through.
applyCostEvent((i) => i.commodityTag === "refrigerant", [0.08, 0.12], new Date("2025-06-15T00:00:00Z"), "Refrigerant supply surcharge", 1.0);

// PLANTED #1: copper increase from three vendors, NOT passed through.
const copperVendors = ["V-1001", "V-1002", "V-1011"];
const copperWhen = monthsBeforeEnd(7);
const copper = applyCostEvent(
  (i) => copperVendors.includes(i.vendorId) && i.commodityTag === "copper",
  [0.055, 0.085],
  copperWhen,
  "Supplier copper surcharge",
  0,
);

// PLANTED #2: steel tariff, only half passed through.
const steelWhen = monthsBeforeEnd(4);
const steel = applyCostEvent((i) => i.commodityTag === "steel", [0.09, 0.12], steelWhen, "Steel tariff surcharge", 0.5);

// ------------------------------------------------------------------ reps & territories

const TERRITORIES: Record<string, [string, string][]> = {
  Northeast: [["Hartford", "CT"], ["Worcester", "MA"], ["Albany", "NY"], ["Allentown", "PA"], ["Providence", "RI"]],
  Southeast: [["Raleigh", "NC"], ["Charlotte", "NC"], ["Greenville", "SC"], ["Jacksonville", "FL"], ["Savannah", "GA"]],
  Midwest: [["Columbus", "OH"], ["Indianapolis", "IN"], ["Grand Rapids", "MI"], ["Madison", "WI"], ["Peoria", "IL"]],
  Southwest: [["Tucson", "AZ"], ["Mesa", "AZ"], ["Albuquerque", "NM"], ["El Paso", "TX"], ["San Antonio", "TX"]],
};
const reps: { id: string; name: string; territory: string; commissionPct: number; overrideRate: number; overrideDepth: [number, number] }[] = [];
let repSeq = 1;
for (const terr of Object.keys(TERRITORIES)) {
  for (let k = 0; k < 3; k++) {
    reps.push({
      id: `R-${String(repSeq++).padStart(3, "0")}`,
      name: `${faker.person.firstName()} ${faker.person.lastName()}`,
      territory: terr,
      commissionPct: round(between(0.18, 0.26), 3),
      overrideRate: 0.035,
      overrideDepth: [0.02, 0.06],
    });
  }
}
// PLANTED #3: two reps who discount heavily.
const discounters = [reps[1], reps[7]];
for (const r of discounters) {
  r.overrideRate = 0.26;
  r.overrideDepth = [0.07, 0.16];
}

// ------------------------------------------------------------------ customers

const SEGMENTS = [
  { name: "Electrical Contractor", division: "Electrical", suffix: ["Electric", "Electrical Contractors", "Power Services"], weight: 30 },
  { name: "HVAC Contractor", division: "HVAC", suffix: ["Heating & Air", "Mechanical", "Comfort Systems"], weight: 28 },
  { name: "MRO / Facilities", division: "Both", suffix: ["Facilities Group", "Property Services", "Maintenance"], weight: 14 },
  { name: "OEM", division: "Both", suffix: ["Manufacturing", "Industries", "Fabrication"], weight: 10 },
  { name: "Institutional", division: "Both", suffix: ["School District", "Health System", "University Facilities"], weight: 8 },
  { name: "Residential Builder", division: "Both", suffix: ["Homes", "Builders", "Development"], weight: 10 },
] as const;
const SIZE = {
  S: { weight: 45, ordersPerMonth: [1, 3], level: "L1", shipTos: [1, 1], children: 0 },
  M: { weight: 32, ordersPerMonth: [3, 6], level: "L2", shipTos: [1, 2], children: 0 },
  L: { weight: 17, ordersPerMonth: [6, 11], level: "L3", shipTos: [2, 4], children: 1 },
  XL: { weight: 6, ordersPerMonth: [10, 18], level: "L4", shipTos: [3, 5], children: 2 },
} as const;
type SizeBand = keyof typeof SIZE;
const LEVELS = ["L1", "L2", "L3", "L4", "L5"];
const LEVEL_MULT: Record<string, number> = { L1: 0.94, L2: 0.88, L3: 0.83, L4: 0.78, L5: 0.72 };
const BUYING_GROUPS = ["Affiliated Trade Alliance", "ProContractor Network", "", "", "", ""];

interface Customer {
  id: string; parentId: string; level: string; name: string; segment: string; sizeBand: SizeBand; buyingGroup: string;
  repId: string; territory: string; city: string; state: string; contractStatus: string; paymentTerms: string;
  creditLimit: number; priceLevel: string;
  // generation-only
  division: string; ordersPerMonth: number; basket: string[]; outlier: boolean; churnMonth: number | null;
}
const customers: Customer[] = [];
let custSeq = 10000;
const usedNames = new Set<string>();
const outliers: { customerId: string; name: string; segment: string; sizeBand: string; expectedLevel: string; actualLevel: string }[] = [];

function buildBasket(division: string, size: SizeBand): string[] {
  const pool = items.filter((i) => division === "Both" || i.division === division);
  const n = { S: 25, M: 45, L: 80, XL: 130 }[size];
  const basket = new Set<string>();
  const w = { A: 8, B: 4, C: 1.5, D: 0.5 } as Record<string, number>;
  let guard = 0;
  while (basket.size < n && guard++ < n * 50) {
    const it = pick(pool);
    if (rand() < w[it.velocityCode] / 8) basket.add(it.sku);
  }
  return [...basket];
}

const PARENTS = 105;
for (let p = 0; p < PARENTS; p++) {
  const seg = weighted(SEGMENTS.map((s) => [s, s.weight] as [typeof s, number]));
  const size = weighted(Object.entries(SIZE).map(([k, v]) => [k as SizeBand, v.weight] as [SizeBand, number]));
  const terr = pick(Object.keys(TERRITORIES));
  const terrReps = reps.filter((r) => r.territory === terr);
  const rep = pick(terrReps);
  let base = "";
  do base = `${faker.person.lastName()} ${pick(seg.suffix)}`; while (usedNames.has(base));
  usedNames.add(base);

  const s = SIZE[size];
  let level: string = s.level;
  // XL national accounts sometimes get L5.
  const contractStatus = size === "XL" ? "national_account" : size === "L" && chance(0.4) ? "contract" : "none";
  if (contractStatus === "national_account" && chance(0.5)) level = "L5";
  // PLANTED #4: ~9% of S/M accounts sit 2 levels too generous.
  const outlier = (size === "S" || size === "M") && chance(0.18);
  const expectedLevel = level;
  if (outlier) level = LEVELS[Math.min(LEVELS.indexOf(level) + 2, 4)];

  const [city, state] = pick(TERRITORIES[terr]);
  const parentId = `C-${custSeq++}`;
  const common = {
    segment: seg.name, sizeBand: size, buyingGroup: pick(BUYING_GROUPS), repId: rep.id, territory: terr,
    contractStatus, paymentTerms: pick(["Net 30", "Net 30", "2% 10 Net 30", "Net 45"]), priceLevel: level,
    division: seg.division, outlier,
  };
  const creditLimit = { S: 15000, M: 50000, L: 150000, XL: 500000 }[size];
  customers.push({ id: parentId, parentId: "", level: "parent", name: base, city, state, creditLimit, ...common, ordersPerMonth: 0, basket: [], churnMonth: null });
  if (outlier) outliers.push({ customerId: parentId, name: base, segment: seg.name, sizeBand: size, expectedLevel, actualLevel: level });

  // Optional child divisions; ship-tos hang off children (or the parent directly).
  const childIds: string[] = [];
  for (let c = 0; c < s.children; c++) {
    const id = `C-${custSeq++}`;
    const division = pick(["Service Division", "Construction Division", "Commercial Division", "Residential Division"]);
    customers.push({ id, parentId, level: "child", name: `${base} – ${division}`, city, state, creditLimit: creditLimit / 2, ...common, ordersPerMonth: 0, basket: [], churnMonth: null });
    childIds.push(id);
  }
  const nShip = int(s.shipTos[0], s.shipTos[1]);
  for (let k = 0; k < nShip; k++) {
    const id = `C-${custSeq++}`;
    const [c2, st2] = k === 0 ? [city, state] : pick(TERRITORIES[terr]);
    const under = childIds.length ? childIds[k % childIds.length] : parentId;
    // 1 in 14 ship-tos stopped buying in the last 9 months (at-risk context for reps).
    const churnMonth = chance(1 / 14) ? int(15, 22) : null;
    customers.push({
      id, parentId: under, level: "ship_to", name: `${base} – ${c2} Branch`, city: c2, state: st2, creditLimit: creditLimit / nShip,
      ...common,
      ordersPerMonth: between(s.ordersPerMonth[0], s.ordersPerMonth[1]) / Math.sqrt(nShip),
      basket: buildBasket(seg.division, size),
      churnMonth,
    });
  }
}
const shipTos = customers.filter((c) => c.level === "ship_to");
const custById = new Map(customers.map((c) => [c.id, c]));
const topParent = (c: Customer): Customer => (c.parentId ? topParent(custById.get(c.parentId)!) : c);

// ------------------------------------------------------------------ price matrix & contracts

const matrix: { id: string; priceLevel: string; category: string; customerId: string; sku: string; multiplier: number | ""; contractPrice: number | ""; startDate: string; endDate: string }[] = [];
let mxSeq = 1;
const catAdj = new Map(CATALOG.map((c) => [c.name, round(noise(0.015), 4)]));
for (const lvl of LEVELS) {
  for (const cat of CATALOG) {
    matrix.push({ id: `MX-${mxSeq++}`, priceLevel: lvl, category: cat.name, customerId: "", sku: "", multiplier: round(LEVEL_MULT[lvl] + catAdj.get(cat.name)!, 4), contractPrice: "", startDate: "2024-01-01", endDate: "" });
  }
}
const matrixMult = (level: string, category: string) =>
  matrix.find((m) => m.priceLevel === level && m.category === category && !m.customerId)!.multiplier as number;

// Contract prices for contract / national accounts on their top basket items, set
// at contract signing (fixed price, so cost increases erode them).
const contractPrice = new Map<string, number>(); // `${parentId}|${sku}`
for (const parent of customers.filter((c) => c.level === "parent" && c.contractStatus !== "none")) {
  const skus = new Set(shipTos.filter((s) => topParent(s).id === parent.id).flatMap((s) => s.basket.slice(0, 20)));
  const start = chance(0.5) ? "2024-07-01" : "2025-01-01";
  for (const sku of [...skus].slice(0, 30)) {
    const it = itemBySku.get(sku)!;
    const p = round(listAt(it, new Date(start)) * matrixMult(parent.priceLevel, it.category) * between(0.93, 0.97), 2);
    contractPrice.set(`${parent.id}|${sku}`, p);
    matrix.push({ id: `MX-${mxSeq++}`, priceLevel: "", category: "", customerId: parent.id, sku, multiplier: "", contractPrice: p, startDate: start, endDate: "2027-06-30" });
  }
}

// ------------------------------------------------------------------ SPAs

const spas: { id: string; vendorId: string; customerId: string; sku: string; spaCost: number; sellPrice: number; startDate: string; endDate: string }[] = [];
const spaByKey = new Map<string, (typeof spas)[number]>();
const expiredSpas: { spaId: string; customerId: string; sku: string; endDate: string }[] = [];
let spaSeq = 1;
for (const parent of customers.filter((c) => c.level === "parent" && (c.sizeBand === "L" || c.sizeBand === "XL"))) {
  const skus = shipTos.filter((s) => topParent(s).id === parent.id).flatMap((s) => s.basket).filter((sku) => (itemBySku.get(sku)!.listPrice > 40));
  for (const sku of [...new Set(skus)].slice(0, int(1, 3))) {
    const it = itemBySku.get(sku)!;
    const start = addDays(START, int(0, 200));
    // PLANTED #5: about 30% expired 3–10 months ago and are still honored.
    const expired = chance(0.3);
    const end = expired ? monthsBeforeEnd(int(3, 10)) : new Date("2027-03-31T00:00:00Z");
    const spaCost = round(it.baseCostAtStart * between(0.78, 0.86), 2);
    const sellPrice = round(spaCost / (1 - between(0.17, 0.22)), 2);
    const row = { id: `SPA-${spaSeq++}`, vendorId: it.vendorId, customerId: parent.id, sku, spaCost, sellPrice, startDate: iso(start), endDate: iso(end) };
    spas.push(row);
    spaByKey.set(`${parent.id}|${sku}`, row);
    if (expired) expiredSpas.push({ spaId: row.id, customerId: parent.id, sku, endDate: row.endDate });
  }
}

// ------------------------------------------------------------------ invoices

/** List price in effect on a date (undo later list increases). */
function listAt(it: Item, d: Date) {
  let p = it.listPrice;
  for (const ev of priceEvents.get(it.sku) ?? []) if (d < ev.date) p /= ev.listMult;
  return p;
}
function costAt(it: Item, d: Date) {
  let c = it.replacementCost;
  for (const ev of priceEvents.get(it.sku) ?? []) if (d < ev.date) c /= ev.costMult;
  return c;
}

const lines: Record<string, string | number>[] = [];
let invSeq = 500000;
let lineSeq = 1;
const months: Date[] = [];
for (let d = new Date(START); d <= END; d.setUTCMonth(d.getUTCMonth() + 1)) months.push(new Date(d));

for (const st of shipTos) {
  const parent = topParent(st);
  const rep = reps.find((r) => r.id === st.repId)!;
  months.forEach((m, mi) => {
    if (st.churnMonth !== null && mi >= st.churnMonth) return;
    const isHvac = st.division === "HVAC";
    const season = isHvac ? 1 + 0.35 * Math.sin(((m.getUTCMonth() - 2) / 12) * 2 * Math.PI) : 1 + 0.12 * Math.sin(((m.getUTCMonth() - 1) / 12) * 2 * Math.PI);
    const growth = 1 + 0.06 * (mi / 24);
    const nOrders = Math.max(0, Math.round(st.ordersPerMonth * season * growth + noise(0.6)));
    const daysInMonth = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 0)).getUTCDate();
    for (let o = 0; o < nOrders; o++) {
      const date = addDays(m, int(0, daysInMonth - 1));
      if (date > END) continue;
      const invoiceId = `INV-${invSeq++}`;
      const nLines = int(1, { S: 4, M: 6, L: 9, XL: 12 }[st.sizeBand]);
      const chosen = new Set<string>();
      for (let l = 0; l < nLines; l++) chosen.add(st.basket[Math.floor(Math.pow(rand(), 1.6) * st.basket.length)]);
      for (const sku of chosen) {
        const it = itemBySku.get(sku)!;
        const list = listAt(it, date);
        const cost = costAt(it, date);
        const qtyBase = it.uom === "FT" ? int(50, 500) : it.uom === "RL" ? int(1, 6) : it.packQty > 1 ? int(1, 5) : it.listPrice > 100 ? int(1, 3) : int(2, 30);
        const qty = Math.max(1, Math.round(qtyBase * { S: 0.7, M: 1, L: 1.4, XL: 2 }[st.sizeBand]));

        let system = list * matrixMult(st.priceLevel, it.category);
        let source = "matrix";
        let unitCost = cost;
        const cp = contractPrice.get(`${parent.id}|${sku}`);
        if (cp !== undefined) { system = cp; source = "contract"; }
        const spa = spaByKey.get(`${parent.id}|${sku}`);
        if (spa && date >= new Date(spa.startDate)) {
          system = spa.sellPrice;
          source = "spa";
          // Vendor only supports the SPA cost while it is active.
          if (date <= new Date(spa.endDate)) unitCost = spa.spaCost;
        }
        let billed = system;
        let override = false;
        let reason = "";
        if (source !== "spa" && chance(rep.overrideRate)) {
          override = true;
          billed = system * (1 - between(rep.overrideDepth[0], rep.overrideDepth[1]));
          reason = weighted([["Competitive match", 5], ["Customer request", 3], ["Volume deal", 2], ["Rep discretion", 3], ["", 2]]);
        }
        const ext = billed * qty;
        lines.push({
          id: `L-${lineSeq++}`,
          invoice_id: invoiceId,
          invoice_date: iso(date),
          customer_id: st.id,
          rep_id: st.repId,
          sku,
          quantity: qty,
          list_price: round(list, 4),
          system_price: round(system, 4),
          billed_price: round(billed, 4),
          unit_cost: round(unitCost, 4),
          price_source: override ? "override" : source,
          override_flag: override ? "true" : "false",
          discount_reason: reason,
          freight_absorbed: chance(st.sizeBand === "S" ? 0.12 : 0.05) ? round(ext * between(0.01, 0.04), 2) : 0,
          cash_discount: st.paymentTerms.startsWith("2%") && chance(0.7) ? round(ext * 0.02, 2) : 0,
        });
      }
    }
  });
}

// ------------------------------------------------------------------ write CSVs

function toCsv(rows: Record<string, unknown>[]): string {
  if (!rows.length) return "";
  const cols = Object.keys(rows[0]);
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(","), ...rows.map((r) => cols.map((c) => esc(r[c])).join(","))].join("\n") + "\n";
}
const snake = (o: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`), v]));

mkdirSync(OUT, { recursive: true });
const write = (name: string, rows: Record<string, unknown>[]) => writeFileSync(join(OUT, `${name}.csv`), toCsv(rows));

write("vendors", VENDORS.map((v) => ({ id: v.id, name: v.name, rebate_pct: round(between(0.01, 0.04), 4) })));
write("reps", reps.map((r) => ({ id: r.id, name: r.name, territory: r.territory, commission_pct: r.commissionPct })));
write("items", items.map(({ familyKey: _f, baseCostAtStart: _b, division: _d, ...rest }) => snake(rest)));
write("cost_changes", costChanges.map(({ passedThrough: _p, ...rest }) => snake(rest)));
write("price_anchors", anchors.map(snake));
write("customers", customers.map(({ division: _d, ordersPerMonth: _o, basket: _b, outlier: _x, churnMonth: _c, ...rest }) => snake(rest)));
write("price_matrix", matrix.map(snake));
write("spas", spas.map(snake));
write("invoice_lines", lines);

// ------------------------------------------------------------------ answer key + summary

const revenue = lines.reduce((s, l) => s + Number(l.billed_price) * Number(l.quantity), 0);
const gp = lines.reduce((s, l) => s + (Number(l.billed_price) - Number(l.unit_cost)) * Number(l.quantity), 0);
const answerKey = {
  seed: SEED,
  period: { start: iso(START), end: iso(END) },
  plantedProblems: {
    copperCostNotPassedThrough: { vendors: copperVendors, effectiveDate: iso(copperWhen), vendorIncreasePct: copper.vendorPct, skuCount: copper.touched.length },
    steelTariffHalfPassedThrough: { effectiveDate: iso(steelWhen), vendorIncreasePct: steel.vendorPct, passThrough: 0.5, skuCount: steel.touched.length },
    peerOutlierCustomers: outliers,
    heavyDiscountingReps: discounters.map((r) => ({ repId: r.id, name: r.name, territory: r.territory })),
    expiredSpasStillHonored: expiredSpas,
  },
  healthyBaseline: { routineIncreaseSkus: routine.touched.length },
};
writeFileSync(join(OUT, "_answer_key.json"), JSON.stringify(answerKey, null, 2));

const parents = customers.filter((c) => c.level === "parent").length;
console.log(`Wrote ${OUT}/ (seed ${SEED})
  items          ${items.length}  (${anchors.length} price anchors)
  vendors        ${VENDORS.length}
  reps           ${reps.length}
  customers      ${customers.length}  (${parents} parents, ${shipTos.length} ship-tos)
  price matrix   ${matrix.length}  rows
  SPAs           ${spas.length}  (${expiredSpas.length} expired but honored)
  cost changes   ${costChanges.length}
  invoice lines  ${lines.length}
  revenue        $${Math.round(revenue).toLocaleString()}  GM ${((gp / revenue) * 100).toFixed(1)}%
Planted: copper ${copper.touched.length} SKUs, steel ${steel.touched.length} SKUs, ${outliers.length} outlier customers, ${discounters.length} discounting reps, ${expiredSpas.length} expired SPAs`);
