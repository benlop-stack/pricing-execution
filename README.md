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
npm run data:generate   # writes data/sample/*.csv
npm run dev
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

## Roadmap
1. Opportunity Cards (margin discovery)
2. Scenario modeling: pass-through, floors and caps, rounding, volume loss; side-by-side impact
3. Approval flow: Draft → Rep review → Exceptions → Approved → Synced → Active, with a timed rep review window and reason codes
4. Account price sheets (PDF / Excel)
5. Realization tracking and price waterfall
