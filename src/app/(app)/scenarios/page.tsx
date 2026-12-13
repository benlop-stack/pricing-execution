import Link from "next/link";
import { RequiresData } from "@/components/workspace/provider";
import { getDiscovery } from "@/lib/opportunities";
import { PRICE_BOOK_ID } from "@/lib/scenarios";
import { KIND_LABEL } from "@/lib/discovery/types";
import { money } from "@/lib/format";
import { KIND_STYLE } from "@/lib/kind-style";

export const metadata = { title: "Scenarios · Pricing Execution" };

export default async function ScenariosPage() {
  const d = await getDiscovery();
  return (
    <RequiresData>
    <div className="mx-auto max-w-6xl px-6 py-8">
      <h1 className="text-2xl font-semibold tracking-tight">Scenarios</h1>
      <p className="mt-1 text-sm text-slate-500">
        Model a price change before anyone approves it: pick how far to go, set guardrails, and see the effect on sales and margin.
      </p>

      <Link
        href={`/scenarios/${PRICE_BOOK_ID}`}
        className="mt-6 flex items-center justify-between rounded-lg border border-slate-200 bg-white p-5 hover:border-slate-300"
      >
        <div>
          <div className="font-semibold">General price increase</div>
          <div className="mt-1 text-sm text-slate-500">
            An across-the-board change on the whole price book, e.g. an annual increase, with a margin floor and caps.
          </div>
        </div>
        <span className="text-sm font-medium text-slate-900">Open →</span>
      </Link>

      <h2 className="mt-8 text-sm font-semibold text-slate-500">Start from an opportunity</h2>
      <div className="mt-3 divide-y divide-slate-100 overflow-hidden rounded-lg border border-slate-200 bg-white">
        {d.opportunities.map((o) => (
          <Link key={o.id} href={`/scenarios/${o.id}`} className="flex items-center gap-4 px-5 py-3 hover:bg-slate-50">
            <span className={`h-2 w-2 shrink-0 rounded-full ${KIND_STYLE[o.kind].dot}`} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{o.title}</div>
              <div className="text-xs text-slate-500">
                {KIND_LABEL[o.kind]} · {o.scope}
              </div>
            </div>
            <span className="text-sm tabular-nums text-emerald-700">{money(o.projectedGpLift)}</span>
          </Link>
        ))}
      </div>
    </div>
    </RequiresData>
  );
}
