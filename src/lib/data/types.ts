export interface Item {
  sku: string;
  description: string;
  category: string;
  subcategory: string;
  brand: string;
  tier: string;
  uom: string;
  packQty: number;
  vendorId: string;
  listPrice: number;
  standardCost: number;
  replacementCost: number;
  velocityCode: string;
  isKvi: boolean;
  commodityTag: string | null;
}

export interface Customer {
  id: string;
  parentId: string | null;
  level: "parent" | "child" | "ship_to";
  name: string;
  segment: string;
  sizeBand: string;
  buyingGroup: string | null;
  repId: string;
  territory: string;
  city: string;
  state: string;
  contractStatus: string;
  paymentTerms: string;
  creditLimit: number;
  priceLevel: string;
}

export interface Rep {
  id: string;
  name: string;
  territory: string;
  commissionPct: number;
}

export interface Vendor {
  id: string;
  name: string;
  rebatePct: number;
}

export interface CostChange {
  id: string;
  sku: string;
  vendorId: string;
  oldCost: number;
  newCost: number;
  effectiveDate: string;
  reason: string;
}

export interface Spa {
  id: string;
  vendorId: string;
  customerId: string; // parent account
  sku: string;
  spaCost: number;
  sellPrice: number;
  startDate: string;
  endDate: string;
}

export interface InvoiceLine {
  id: string;
  invoiceId: string;
  date: string; // YYYY-MM-DD
  customerId: string; // ship-to
  repId: string;
  sku: string;
  qty: number;
  listPrice: number;
  systemPrice: number;
  billedPrice: number;
  unitCost: number;
  priceSource: "matrix" | "contract" | "spa" | "override";
  override: boolean;
  discountReason: string | null;
}

export interface Dataset {
  items: Item[];
  customers: Customer[];
  reps: Rep[];
  vendors: Vendor[];
  costChanges: CostChange[];
  spas: Spa[];
  lines: InvoiceLine[];
  asOf: string; // latest invoice date
}
