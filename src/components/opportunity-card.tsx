"use client";

import { useState } from "react";
import { KIND_LABEL, type DetailTable, type Opportunity, type OpportunityKind } from "@/lib/discovery/types";
import { date, money, pct } from "@/lib/format";

export const KIND_STYLE: Record<OpportunityKind, { bar: string; badge: string; dot: string }> = {
  cost_push: { bar: "bg-amber-500", badge: "bg-amber-50 text-amber-800 ring-amber-200", dot: "bg-amber-500" },
  peer_outlier: { bar: "bg-violet-500", badge: "bg-violet-50 text-violet-800 ring-violet-200", dot: "bg-violet-500" },
  override_leak: { bar: "bg-rose-500", badge: "bg-rose-50 text-rose-800 ring-rose-200", dot: "bg-rose-500" },
  expired_spa: { bar: "bg-sky-500", badge: "bg-sky-50 text-sky-800 ring-sky-200", dot: "bg-sky-500" },
};

export function OpportunityCard({ o, dismissed, onDismiss }: { o: Opportunity; dismissed: boolean; onDismiss: () => void }) {
  const [open, setOpen] = useState(false);
  const s = KIND_STYLE[o.kind];

  return (
    <article className={`relative overflow-hidden rounded-lg border border-slate-200 bg-white ${dismissed ? "opacity-60" : ""}`}>
      <div className={`absolute inset-y-0 left-0 w-1 ${s.bar}`} />
      <div className="p-5 pl-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className={`rounded-full px-2 py-0.5 font-medium ring-1 ring-inset ${s.badge}`}>{KIND_LABEL[o.kind]}</span>
              <span className="text-slate-500">{o.scope}</span>
              <span className="text-slate-300">{o.id}</span>
            </div>
            <h2 className="mt-2 text-base font-semibold leading-snug">{o.title}</h2>
          </div>
          <div className="text-right">
            <div className="text-2xl font-semibold tabular-nums text-emerald-700">{money(o.projectedGpLift)}</div>
            <div className="text-xs text-slate-500">yearly GP gain</div>
          </div>
        </div>

        <dl className="mt-4 grid grid-cols-3 gap-4 border-y border-slate-100 py-3 text-sm">
          <Metric label="Current gross margin" value={pct(o.currentMarginPct)} />
          <Metric label="Suggested price change" value={pct(o.recommendedChangePct, 1, true)} />
          <div>
            <dt className="text-xs text-slate-500">Confidence</dt>
            <dd className="mt-1 flex items-center gap-2">
              <div className="h-1.5 w-20 rounded-full bg-slate-100">
                <div className="h-1.5 rounded-full bg-slate-700" style={{ width: `${o.confidence * 100}%` }} />
              </div>
              <span className="font-medium tabular-nums">{Math.round(o.confidence * 100)}%</span>
            </dd>
          </div>
        </dl>

        <p className="mt-3 text-sm leading-relaxed text-slate-700">{o.rationale}</p>
        <p className="mt-2 text-sm">
          <span className="font-medium">Next step: </span>
          <span className="text-slate-700">{o.action}</span>
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
          <button onClick={() => setOpen(!open)} className="rounded-md border border-slate-200 px-3 py-1.5 hover:bg-slate-50">
            {open ? "Hide details" : `Show details (${o.details.rows.length})`}
          </button>
          <button
            disabled
            title="Coming with the Scenarios screen"
            className="rounded-md bg-slate-900 px-3 py-1.5 font-medium text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            Model in scenario
          </button>
          <button onClick={onDismiss} className="ml-auto rounded-md px-3 py-1.5 text-slate-500 hover:bg-slate-50 hover:text-slate-900">
            {dismissed ? "Restore" : "Dismiss"}
          </button>
        </div>

        {open && <Details table={o.details} />}
      </div>
    </article>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-1 font-medium tabular-nums">{value}</dd>
    </div>
  );
}

function fmt(v: string | number, f?: DetailTable["columns"][number]["format"]) {
  if (typeof v === "number") {
    if (f === "money") return money(v);
    if (f === "pct") return pct(v);
    if (f === "int") return v.toLocaleString("en-US");
  }
  if (f === "date") return date(String(v));
  return String(v);
}

function Details({ table }: { table: DetailTable }) {
  return (
    <div className="mt-4 overflow-x-auto rounded-md border border-slate-200">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-xs text-slate-500">
          <tr>
            {table.columns.map((c) => (
              <th key={c.key} className={`px-3 py-2 font-medium ${c.format && c.format !== "text" && c.format !== "date" ? "text-right" : "text-left"}`}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {table.rows.map((r, i) => (
            <tr key={i}>
              {table.columns.map((c) => (
                <td
                  key={c.key}
                  className={`px-3 py-2 ${c.format && c.format !== "text" && c.format !== "date" ? "text-right tabular-nums" : ""}`}
                >
                  {fmt(r[c.key], c.format)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
