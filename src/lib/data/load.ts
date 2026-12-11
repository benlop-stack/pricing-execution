/**
 * Loads the sample dataset from CSV (data/sample). Later this will read from
 * Postgres; the rest of the app only depends on the `Dataset` shape.
 */
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import Papa from "papaparse";
import type { Dataset, Item, Customer, Rep, Vendor, CostChange, Spa, InvoiceLine } from "./types";

function read(dir: string, name: string): Record<string, string>[] {
  const text = readFileSync(join(dir, `${name}.csv`), "utf8");
  const out = Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: true });
  if (out.errors.length) throw new Error(`${name}.csv: ${out.errors[0].message} (row ${out.errors[0].row})`);
  return out.data;
}
const num = (s: string) => (s === "" || s === undefined ? 0 : Number(s));

export function loadDataset(dir = join(process.cwd(), "data", "sample")): Dataset {
  if (!existsSync(join(dir, "invoice_lines.csv"))) {
    throw new Error(`No sample data in ${dir}. Run: npm run data:generate`);
  }
  const items: Item[] = read(dir, "items").map((r) => ({
    sku: r.sku,
    description: r.description,
    category: r.category,
    subcategory: r.subcategory,
    brand: r.brand,
    tier: r.tier,
    uom: r.uom,
    packQty: num(r.pack_qty),
    vendorId: r.vendor_id,
    listPrice: num(r.list_price),
    standardCost: num(r.standard_cost),
    replacementCost: num(r.replacement_cost),
    velocityCode: r.velocity_code,
    isKvi: r.is_kvi === "true",
    commodityTag: r.commodity_tag || null,
  }));
  const customers: Customer[] = read(dir, "customers").map((r) => ({
    id: r.id,
    parentId: r.parent_id || null,
    level: r.level as Customer["level"],
    name: r.name,
    segment: r.segment,
    sizeBand: r.size_band,
    buyingGroup: r.buying_group || null,
    repId: r.rep_id,
    territory: r.territory,
    city: r.city,
    state: r.state,
    contractStatus: r.contract_status,
    paymentTerms: r.payment_terms,
    creditLimit: num(r.credit_limit),
    priceLevel: r.price_level,
  }));
  const reps: Rep[] = read(dir, "reps").map((r) => ({
    id: r.id,
    name: r.name,
    territory: r.territory,
    commissionPct: num(r.commission_pct),
  }));
  const vendors: Vendor[] = read(dir, "vendors").map((r) => ({ id: r.id, name: r.name, rebatePct: num(r.rebate_pct) }));
  const costChanges: CostChange[] = read(dir, "cost_changes").map((r) => ({
    id: r.id,
    sku: r.sku,
    vendorId: r.vendor_id,
    oldCost: num(r.old_cost),
    newCost: num(r.new_cost),
    effectiveDate: r.effective_date,
    reason: r.reason,
  }));
  const spas: Spa[] = read(dir, "spas").map((r) => ({
    id: r.id,
    vendorId: r.vendor_id,
    customerId: r.customer_id,
    sku: r.sku,
    spaCost: num(r.spa_cost),
    sellPrice: num(r.sell_price),
    startDate: r.start_date,
    endDate: r.end_date,
  }));
  const lines: InvoiceLine[] = read(dir, "invoice_lines").map((r) => ({
    id: r.id,
    invoiceId: r.invoice_id,
    date: r.invoice_date,
    customerId: r.customer_id,
    repId: r.rep_id,
    sku: r.sku,
    qty: num(r.quantity),
    listPrice: num(r.list_price),
    systemPrice: num(r.system_price),
    billedPrice: num(r.billed_price),
    unitCost: num(r.unit_cost),
    priceSource: r.price_source as InvoiceLine["priceSource"],
    override: r.override_flag === "true",
    discountReason: r.discount_reason || null,
  }));
  const asOf = lines.reduce((m, l) => (l.date > m ? l.date : m), "");
  return { items, customers, reps, vendors, costChanges, spas, lines, asOf };
}
