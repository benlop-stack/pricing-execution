import { getDiscovery } from "@/lib/opportunities";
import { OpportunityBoard } from "@/components/opportunity-board";
import { date, money, pct } from "@/lib/format";
import { RequiresData } from "@/components/workspace/provider";

export const metadata = { title: "Opportunities · Pricing Execution" };

export default async function OpportunitiesPage() {
  const d = await getDiscovery();
  const total = d.opportunities.reduce((s, o) => s + o.projectedGpLift, 0);
  const gm = d.trailingGrossProfit / d.trailingRevenue;

  return (
    <RequiresData>
    <div className="mx-auto max-w-6xl px-6 py-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Margin opportunities</h1>
          <p className="mt-1 text-sm text-slate-500">
            Found in sales from {date(d.windowStart)} to {date(d.asOf)}. Ranked by yearly gross profit gain.
          </p>
        </div>
      </header>

      <section className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Yearly GP opportunity" value={money(total, true)} sub={`${pct(total / d.trailingGrossProfit)} more gross profit`} strong />
        <Stat label="As share of sales" value={pct(total / d.trailingRevenue)} sub="margin points available" />
        <Stat label="Sales, last 12 months" value={money(d.trailingRevenue, true)} sub={`Gross margin ${pct(gm)}`} />
        <Stat label="Opportunities" value={String(d.opportunities.length)} sub="from 4 detectors" />
      </section>

      <OpportunityBoard opportunities={d.opportunities} />
    </div>
    </RequiresData>
  );
}

function Stat({ label, value, sub, strong }: { label: string; value: string; sub: string; strong?: boolean }) {
  return (
    <div className={`rounded-lg border p-4 ${strong ? "border-emerald-200 bg-emerald-50" : "border-slate-200 bg-white"}`}>
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className={`mt-1 text-2xl font-semibold tabular-nums ${strong ? "text-emerald-700" : ""}`}>{value}</div>
      <div className="mt-0.5 text-xs text-slate-500">{sub}</div>
    </div>
  );
}
