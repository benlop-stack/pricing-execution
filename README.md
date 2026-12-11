# Pricing Execution

A pricing execution platform for B2B distributors. It finds margin leaks, models price changes, routes them through rep review, sends them to the ERP, and tracks whether the new prices actually show up on invoices.

Built first for pricing & analytics consulting work: one workspace per client.

## Stack
- **Next.js + TypeScript**: the screens and the server-side pricing math
- **Supabase (Postgres)**: database and sign-in; row-level security keeps each client's data separate
- **Drizzle**: database schema and queries (`src/db/schema.ts`)
- **Tailwind**: styling
- **Vercel**: hosting

## Getting started
```bash
npm install
npm run dev             # generates the sample data on first run
npm test                # checks the discovery engine and scenario math
```

## Sample data
`scripts/generate-data.ts` builds a fictional electrical + HVAC distributor (same seed → same data):

| Table | Rows (seed 42) |
|---|---|
| Items (SKUs) | ~1,900, in good-better-best tiers, pack sizes and a private label |
| Customers | ~300: parent → division → ship-to |
| Invoice lines | ~66,000 over 24 months (Dec 2024 – Nov 2026), ~$28M revenue at ~31% gross margin |
| Plus | vendors, reps, price matrix, contract prices, SPAs, supplier cost history, price anchors |

These problems are planted in the data so the discovery engine has something to find (listed in `data/sample/_answer_key.json`):
1. A copper cost increase from three vendors, never passed on to customers
2. A steel tariff, only half passed on
3. Customers on a price level much too generous for their size
4. Two reps who discount far more than the rest
5. Special pricing agreements (SPAs) that expired but are still being honored

## Opportunity Cards (`/opportunities`)
The discovery engine (`src/lib/discovery/`) reads the last 12 months of invoices and produces ranked Opportunity Cards. Each card has the yearly gross profit gain, current margin, suggested price change, a confidence score, the reason it was flagged and a details table.

| Detector | What it looks for |
|---|---|
| Cost not passed on | Supplier cost increases where the same customers kept paying about the same price for the same SKUs (contract and SPA prices left out) |
| Underpriced vs peers | Accounts paying 6%+ less than the median account of the same segment and size, relative to list price |
| Rep discounting | Reps whose override rate is at least twice the median rep's |
| Expired SPA | SPAs that ended but are still billed at the special price after the vendor stopped funding them |

`npm test` checks the engine against the problems planted in the sample data.

## Scenarios (`/scenarios`)
Model a price change before anyone approves it. Open one from any Opportunity Card ("Model in scenario") or start a general price increase on the whole price book.

- **Starting point** (`src/lib/scenario/build.ts`): one row per account × item bought in the last 12 months, with today's price and cost and a *target* price that fully fixes the opportunity. Built at build time.
- **Levers** (`src/lib/scenario/simulate.ts`, runs in the browser): share of the gap to close (or a general % change), then guardrails in this order: key items get a share of the increase → minimum gross margin → largest increase on one price → rounding (never past the limit). Volume lost per 1% increase sets the volume assumption.
- **Results:** sales, gross profit and margin today vs. scenario; accounts, items and prices changed; guardrail hits; accounts by average price change; and each account's item prices.

Lever settings are saved in the browser until the database is connected.

## Roadmap
1. ~~Opportunity Cards (margin discovery)~~ ✓
2. ~~Scenario modeling: pass-through, floors and caps, rounding, volume loss; side-by-side impact~~ ✓
3. Approval flow: Draft → Rep review → Exceptions → Approved → Synced → Active, with a timed rep review window and reason codes
4. Account price sheets (PDF / Excel)
5. Realization tracking and price waterfall
