/**
 * Canonical data model for the pricing execution platform.
 *
 * Every business table carries `workspaceId`: one workspace per consulting
 * client, so each client's data stays separate (enforced with Supabase
 * row-level security on `workspace_id`).
 *
 * Money is stored as numeric(14,4); percentages as numeric(7,4) fractions
 * (0.2250 = 22.5%).
 */
import {
  pgTable,
  pgEnum,
  uuid,
  text,
  integer,
  numeric,
  boolean,
  date,
  timestamp,
  jsonb,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";

const money = (name: string) => numeric(name, { precision: 14, scale: 4 });
const pct = (name: string) => numeric(name, { precision: 7, scale: 4 });

// ---------------------------------------------------------------- tenancy
// Created by supabase/migrations/0001_workspaces.sql, which also holds the
// row-level security policies. Keep these definitions in step with it.

export const memberRole = pgEnum("member_role", [
  "owner", // you, the consultant
  "analyst", // builds scenarios and guardrails
  "manager", // approves out-of-policy exceptions
  "rep", // reviews price changes for their accounts
  "viewer",
]);

export const workspaces = pgTable("workspaces", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  industry: text("industry"),
  dataSource: text("data_source").notNull().default("none"), // sample | uploaded | none
  createdBy: uuid("created_by").notNull(), // auth.users.id
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const workspaceMembers = pgTable(
  "workspace_members",
  {
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull(), // auth.users.id
    role: memberRole("role").notNull(),
    email: text("email").notNull(),
    repId: text("rep_id"), // links a rep login to their accounts
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("workspace_members_pkey").on(t.workspaceId, t.userId)],
);

export const workspaceInvites = pgTable("workspace_invites", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  role: memberRole("role").notNull(),
  invitedBy: uuid("invited_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
});

export const opportunityStates = pgTable("opportunity_states", {
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  opportunityKey: text("opportunity_key").notNull(),
  status: text("status").notNull(), // dismissed
  updatedBy: uuid("updated_by").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const scenarioSettings = pgTable("scenario_settings", {
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  scenarioKey: text("scenario_key").notNull(),
  levers: jsonb("levers").notNull(),
  updatedBy: uuid("updated_by").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// ---------------------------------------------------------------- master data

export const vendors = pgTable("vendors", {
  workspaceId: uuid("workspace_id").notNull(),
  id: text("id").notNull(), // ERP vendor id, e.g. V-1001
  name: text("name").notNull(),
  rebatePct: pct("rebate_pct").notNull().default("0"), // back-end volume rebate
}, (t) => [uniqueIndex("vendors_pk").on(t.workspaceId, t.id)]);

export const reps = pgTable("reps", {
  workspaceId: uuid("workspace_id").notNull(),
  id: text("id").notNull(),
  name: text("name").notNull(),
  territory: text("territory").notNull(),
  commissionPct: pct("commission_pct").notNull(), // share of gross profit
}, (t) => [uniqueIndex("reps_pk").on(t.workspaceId, t.id)]);

/** Item / SKU master. */
export const items = pgTable("items", {
  workspaceId: uuid("workspace_id").notNull(),
  sku: text("sku").notNull(),
  description: text("description").notNull(),
  category: text("category").notNull(),
  subcategory: text("subcategory").notNull(),
  brand: text("brand").notNull(),
  tier: text("tier").notNull(), // good | better | best | private_label
  uom: text("uom").notNull(), // EA, BX, CS, FT, RL
  packQty: integer("pack_qty").notNull().default(1),
  vendorId: text("vendor_id").notNull(),
  listPrice: money("list_price").notNull(),
  standardCost: money("standard_cost").notNull(),
  replacementCost: money("replacement_cost").notNull(), // latest landed cost
  velocityCode: text("velocity_code").notNull(), // A | B | C | D
  isKvi: boolean("is_kvi").notNull().default(false),
  commodityTag: text("commodity_tag"), // copper, steel, resin, aluminum
}, (t) => [
  uniqueIndex("items_pk").on(t.workspaceId, t.sku),
  index("items_category").on(t.workspaceId, t.category),
]);

/** Supplier cost history: used to detect cost increases not passed on. */
export const costChanges = pgTable("cost_changes", {
  workspaceId: uuid("workspace_id").notNull(),
  id: text("id").notNull(),
  sku: text("sku").notNull(),
  vendorId: text("vendor_id").notNull(),
  oldCost: money("old_cost").notNull(),
  newCost: money("new_cost").notNull(),
  effectiveDate: date("effective_date").notNull(),
  reason: text("reason"), // supplier increase, tariff, freight
}, (t) => [uniqueIndex("cost_changes_pk").on(t.workspaceId, t.id)]);

/** Product / price anchors: good-better-best ladders, pack sizes, private label. */
export const priceAnchors = pgTable("price_anchors", {
  workspaceId: uuid("workspace_id").notNull(),
  anchorSku: text("anchor_sku").notNull(),
  linkedSku: text("linked_sku").notNull(),
  relationship: text("relationship").notNull(), // gbb | pack | private_label
  ratio: numeric("ratio", { precision: 10, scale: 4 }).notNull(), // linked price = anchor price × ratio
}, (t) => [uniqueIndex("price_anchors_pk").on(t.workspaceId, t.anchorSku, t.linkedSku)]);

/** Customer master with hierarchy: parent → child → ship-to. */
export const customers = pgTable("customers", {
  workspaceId: uuid("workspace_id").notNull(),
  id: text("id").notNull(),
  parentId: text("parent_id"),
  level: text("level").notNull(), // parent | child | ship_to
  name: text("name").notNull(),
  segment: text("segment").notNull(), // contractor, OEM, MRO, institutional, residential builder
  sizeBand: text("size_band").notNull(), // S | M | L | XL
  buyingGroup: text("buying_group"),
  repId: text("rep_id").notNull(),
  territory: text("territory").notNull(),
  city: text("city").notNull(),
  state: text("state").notNull(),
  contractStatus: text("contract_status").notNull(), // none | contract | national_account
  paymentTerms: text("payment_terms").notNull(),
  creditLimit: money("credit_limit").notNull(),
  priceLevel: text("price_level").notNull(), // matrix column, e.g. L1..L5
}, (t) => [
  uniqueIndex("customers_pk").on(t.workspaceId, t.id),
  index("customers_parent").on(t.workspaceId, t.parentId),
]);

// ---------------------------------------------------------------- pricing

/**
 * Price matrix: multiplier on list price per price level × category.
 * Contract rows (customerId set) override the matrix for one item.
 */
export const priceMatrix = pgTable("price_matrix", {
  workspaceId: uuid("workspace_id").notNull(),
  id: text("id").notNull(),
  priceLevel: text("price_level"),
  category: text("category"),
  customerId: text("customer_id"),
  sku: text("sku"),
  multiplier: numeric("multiplier", { precision: 8, scale: 4 }), // × list
  contractPrice: money("contract_price"),
  startDate: date("start_date").notNull(),
  endDate: date("end_date"),
}, (t) => [uniqueIndex("price_matrix_pk").on(t.workspaceId, t.id)]);

/** Special Pricing Agreements: vendor-supported cost for a customer + item. */
export const spas = pgTable("spas", {
  workspaceId: uuid("workspace_id").notNull(),
  id: text("id").notNull(),
  vendorId: text("vendor_id").notNull(),
  customerId: text("customer_id").notNull(),
  sku: text("sku").notNull(),
  spaCost: money("spa_cost").notNull(),
  sellPrice: money("sell_price").notNull(),
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
}, (t) => [uniqueIndex("spas_pk").on(t.workspaceId, t.id)]);

// ---------------------------------------------------------------- transactions

export const invoiceLines = pgTable("invoice_lines", {
  workspaceId: uuid("workspace_id").notNull(),
  id: text("id").notNull(),
  invoiceId: text("invoice_id").notNull(),
  invoiceDate: date("invoice_date").notNull(),
  customerId: text("customer_id").notNull(), // ship-to
  repId: text("rep_id").notNull(),
  sku: text("sku").notNull(),
  quantity: integer("quantity").notNull(),
  listPrice: money("list_price").notNull(),
  systemPrice: money("system_price").notNull(), // what the matrix said
  billedPrice: money("billed_price").notNull(), // what was invoiced
  unitCost: money("unit_cost").notNull(),
  priceSource: text("price_source").notNull(), // matrix | contract | spa | override
  overrideFlag: boolean("override_flag").notNull().default(false),
  discountReason: text("discount_reason"),
  freightAbsorbed: money("freight_absorbed").notNull().default("0"),
  cashDiscount: money("cash_discount").notNull().default("0"),
}, (t) => [
  uniqueIndex("invoice_lines_pk").on(t.workspaceId, t.id),
  index("invoice_lines_cust").on(t.workspaceId, t.customerId),
  index("invoice_lines_sku").on(t.workspaceId, t.sku),
  index("invoice_lines_date").on(t.workspaceId, t.invoiceDate),
]);

// ---------------------------------------------------------------- execution workflow

export const projectStatus = pgEnum("project_status", ["planning", "in_progress", "live", "closed"]);

/** A pricing initiative, e.g. "Q1 copper pass-through". */
export const projects = pgTable("projects", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id").notNull(),
  name: text("name").notNull(),
  goal: text("goal"),
  targetGpLift: money("target_gp_lift"),
  status: projectStatus("status").notNull().default("planning"),
  ownerId: uuid("owner_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Margin opportunities found by the discovery jobs. */
export const opportunities = pgTable("opportunities", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id").notNull(),
  kind: text("kind").notNull(), // cost_push | peer_outlier | override_leak | expired_spa
  title: text("title").notNull(),
  scope: jsonb("scope").notNull(), // { customerIds, skus, category, segment }
  currentMarginPct: pct("current_margin_pct"),
  recommendedChangePct: pct("recommended_change_pct"),
  projectedGpLift: money("projected_gp_lift"),
  confidence: numeric("confidence", { precision: 4, scale: 3 }),
  rationale: text("rationale").notNull(),
  status: text("status").notNull().default("new"), // new | in_project | dismissed
  projectId: uuid("project_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** What-if scenario: rules applied to a slice of the price book. */
export const scenarios = pgTable("scenarios", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id").notNull(),
  projectId: uuid("project_id"),
  name: text("name").notNull(),
  rules: jsonb("rules").notNull(), // pass-through %, floors, caps, rounding, elasticity
  results: jsonb("results"), // cached side-by-side summary
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const batchStage = pgEnum("batch_stage", [
  "draft",
  "rep_review",
  "exception_triage",
  "approved",
  "synced",
  "active",
  "rolled_back",
]);

/** A set of price changes moving through approval together. */
export const priceBatches = pgTable("price_batches", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id").notNull(),
  scenarioId: uuid("scenario_id").notNull(),
  name: text("name").notNull(),
  stage: batchStage("stage").notNull().default("draft"),
  reviewDeadline: timestamp("review_deadline", { withTimezone: true }),
  effectiveDate: date("effective_date"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** One proposed price per customer × item. */
export const priceChanges = pgTable("price_changes", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id").notNull(),
  batchId: uuid("batch_id").notNull(),
  customerId: text("customer_id").notNull(),
  sku: text("sku").notNull(),
  repId: text("rep_id").notNull(),
  oldPrice: money("old_price").notNull(),
  newPrice: money("new_price").notNull(),
  status: text("status").notNull().default("proposed"), // proposed | flagged | held | approved
}, (t) => [index("price_changes_batch").on(t.batchId)]);

export const exceptionReason = pgEnum("exception_reason", [
  "competitive_bid",
  "contract_lock",
  "strategic_account",
  "volume_commitment",
]);

/** A rep's objection to one price change; always expires. */
export const exceptions = pgTable("exceptions", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id").notNull(),
  priceChangeId: uuid("price_change_id").notNull(),
  reason: exceptionReason("reason").notNull(),
  note: text("note"),
  attachmentUrl: text("attachment_url"),
  holdUntil: date("hold_until").notNull(),
  decision: text("decision"), // approved | rejected
  decidedBy: uuid("decided_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Append-only audit trail of every change. */
export const auditLog = pgTable("audit_log", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id").notNull(),
  entity: text("entity").notNull(),
  entityId: text("entity_id").notNull(),
  action: text("action").notNull(),
  actorId: uuid("actor_id"),
  detail: jsonb("detail"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
