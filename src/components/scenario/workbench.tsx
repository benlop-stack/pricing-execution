"use client";

import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useWorkspace } from "@/components/workspace/provider";
import { KIND_LABEL } from "@/lib/discovery/types";
import { money, pct } from "@/lib/format";
import { priceRow, simulate, type ScenarioResult } from "@/lib/scenario/simulate";
import type { Levers, Rounding, ScenarioBase } from "@/lib/scenario/types";
import { Histogram } from "./histogram";

const ROUNDING: { value: Rounding; label: string }[] = [
  { value: "none", label: "No rounding" },
  { value: "cent", label: "Up to the cent" },
  { value: "05", label: "Up to $0.05" },
  { value: "10", label: "Up to $0.10" },
  { value: "95", label: "Ending .95 (prices over $5)" },
  { value: "99", label: "Ending .99 (prices over $5)" },
];

type SaveState = "loading" | "saved" | "saving" | "unsaved" | "error";

export function Workbench({ base }: { base: ScenarioBase }) {
  const { supabase, current, canEdit } = useWorkspace();
  const [levers, setLevers] = useState<Levers>(base.defaults);
  const [save, setSave] = useState<SaveState>("loading");
  const lastSaved = useRef<string>("");

  // Lever settings are saved per workspace and scenario, shared by the workspace's members.
  useEffect(() => {
    let live = true;
    supabase
      .from("scenario_settings")
      .select("levers")
      .eq("workspace_id", current.id)
      .eq("scenario_key", base.key)
      .maybeSingle()
      .then(({ data }) => {
        if (!live) return;
        const next = data ? { ...base.defaults, ...(data.levers as Partial<Levers>) } : base.defaults;
        lastSaved.current = JSON.stringify(next);
        setLevers(next);
        setSave("saved");
      });
    return () => {
      live = false;
    };
  }, [supabase, current.id, base.key, base.defaults]);

  // Save a moment after the last change.
  useEffect(() => {
    if (save === "loading" || !canEdit) return;
    const json = JSON.stringify(levers);
    if (json === lastSaved.current) return;
    setSave("unsaved");
    const t = setTimeout(async () => {
      setSave("saving");
      const { error } = await supabase
        .from("scenario_settings")
        .upsert({ workspace_id: current.id, scenario_key: base.key, levers });
      if (error) return setSave("error");
      lastSaved.current = json;
      setSave("saved");
    }, 700);
    return () => clearTimeout(t);
  }, [levers, save, canEdit, supabase, current.id, base.key]);

  const set = <K extends keyof Levers>(k: K, v: Levers[K]) => setLevers((L) => ({ ...L, [k]: v }));
  const deferred = useDeferredValue(levers);
  const result = useMemo(() => simulate(base, deferred), [base, deferred]);
  const isBook = base.kind === "price_book";
  const changed = JSON.stringify(levers) !== JSON.stringify(base.defaults);

  return (
    <div className="mt-3">
      <header>
        <div className="text-xs font-medium text-slate-500">{base.kind === "price_book" ? "Price book" : KIND_LABEL[base.kind]} scenario</div>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">{base.title}</h1>
        <p className="mt-1 text-sm text-slate-500">
          {base.subtitle} · {base.rows.length.toLocaleString()} account × item prices. Results use the last 12 months&apos; units at today&apos;s
          prices and costs.
        </p>
      </header>

      <div className="mt-6 grid gap-6 lg:grid-cols-[320px_1fr]">
        {/* ------------------------------------------------ levers */}
        <aside className="h-fit rounded-lg border border-slate-200 bg-white p-5 lg:sticky lg:top-6">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Levers</h2>
            <button
              onClick={() => setLevers(base.defaults)}
              disabled={!changed}
              className="text-xs text-slate-500 hover:text-slate-900 disabled:opacity-40"
            >
              Reset
            </button>
          </div>

          <div className="mt-4 flex flex-col gap-5">
            {!isBook && (
              <Slider
                label={base.closeLabel}
                help={base.closeHelp}
                value={levers.close}
                min={0}
                max={1}
                step={0.05}
                format={(v) => pct(v, 0)}
                onChange={(v) => set("close", v)}
              />
            )}
            <Slider
              label={isBook ? "General price increase" : "Extra change on all items"}
              help={isBook ? "Applied to every account and item, before the guardrails below." : "Optional, on top of the move above."}
              value={levers.general}
              min={-0.05}
              max={0.12}
              step={0.005}
              format={(v) => pct(v, 1, true)}
              onChange={(v) => set("general", v)}
            />

            <hr className="border-slate-100" />
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-400">Guardrails</div>

            <Slider
              label="Key items get"
              help="Share of the increase applied to key value items: the high-volume items customers know the price of."
              value={levers.kviShare}
              min={0}
              max={1}
              step={0.05}
              format={(v) => `${pct(v, 0)} of it`}
              onChange={(v) => set("kviShare", v)}
            />
            <Slider
              label="Largest increase on one price"
              help="No account pays more than this extra on any one item."
              value={levers.cap}
              min={0.01}
              max={0.3}
              step={0.005}
              format={(v) => pct(v, 1)}
              onChange={(v) => set("cap", v)}
            />
            <div>
              <label className="flex items-center gap-2 text-sm font-medium">
                <input type="checkbox" checked={levers.floor !== null} onChange={(e) => set("floor", e.target.checked ? 0.2 : null)} />
                Minimum gross margin
              </label>
              {levers.floor !== null && (
                <div className="mt-2">
                  <Slider
                    label=""
                    help="Prices below this margin are raised to it (still within the largest increase)."
                    value={levers.floor}
                    min={0.05}
                    max={0.4}
                    step={0.01}
                    format={(v) => pct(v, 0)}
                    onChange={(v) => set("floor", v)}
                  />
                </div>
              )}
            </div>
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              Rounding
              <select
                value={levers.rounding}
                onChange={(e) => set("rounding", e.target.value as Rounding)}
                className="rounded-md border border-slate-200 bg-white px-2 py-1.5 font-normal"
              >
                {ROUNDING.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1" checked={levers.skipLocked} onChange={(e) => set("skipLocked", e.target.checked)} />
              <span>
                <span className="font-medium">Leave contract and SPA prices alone</span>
                <span className="block text-xs text-slate-500">They&apos;re fixed until renewal.</span>
              </span>
            </label>

            <hr className="border-slate-100" />
            <Slider
              label="Volume lost per 1% increase"
              help="How much customers buy less when prices go up. 0.5 means a 4% increase loses 2% of units."
              value={levers.elasticity}
              min={0}
              max={2}
              step={0.1}
              format={(v) => v.toFixed(1)}
              onChange={(v) => set("elasticity", v)}
            />
          </div>
        </aside>

        {/* ------------------------------------------------ results */}
        <div className="flex min-w-0 flex-col gap-6">
          <Ledger r={result} cardLift={base.cardLift} />
          <Reach r={result} base={base} levers={deferred} />
          <section className="rounded-lg border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-semibold">Accounts by average price change</h2>
            <p className="mt-0.5 text-xs text-slate-500">Each account&apos;s change, weighted by what it buys.</p>
            <Histogram data={result.histogram} />
          </section>
          <AccountsTable r={result} base={base} levers={deferred} />
          <div className="flex items-center justify-end gap-3">
            <span className={`text-xs ${save === "error" ? "text-rose-700" : "text-slate-500"}`}>
              {!canEdit
                ? "View only: your role can try levers, but changes aren't saved."
                : { loading: "Loading saved settings…", saved: `Settings saved for everyone in ${current.name}.`, saving: "Saving…", unsaved: "Saving…", error: "Couldn't save. Check your connection." }[save]}
            </span>
            <button
              disabled
              title="Coming with the Approvals screen"
              className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              Send to approvals
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ pieces

function Slider(props: {
  label: string;
  help?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
}) {
  return (
    <label className="block">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-medium">{props.label}</span>
        <span className="text-sm font-semibold tabular-nums">{props.format(props.value)}</span>
      </div>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        onChange={(e) => props.onChange(Number(e.target.value))}
        className="mt-2 w-full accent-slate-900"
      />
      {props.help && <span className="mt-1 block text-xs leading-snug text-slate-500">{props.help}</span>}
    </label>
  );
}

function Ledger({ r, cardLift }: { r: ScenarioResult; cardLift: number | null }) {
  const dGp = r.next.gp - r.base.gp;
  const bGm = r.base.gp / r.base.revenue;
  const nGm = r.next.revenue ? r.next.gp / r.next.revenue : 0;
  const rows = [
    { label: "Sales", base: money(r.base.revenue), next: money(r.next.revenue), diff: r.next.revenue - r.base.revenue, fmt: money },
    { label: "Gross profit", base: money(r.base.gp), next: money(r.next.gp), diff: dGp, fmt: money },
    {
      label: "Gross margin",
      base: pct(bGm),
      next: pct(nGm),
      diff: nGm - bGm,
      fmt: (x: number) => `${((x * 100).toFixed(1))} pts`,
    },
  ];
  return (
    <section className="rounded-lg border border-slate-200 bg-white">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-100 p-5">
        <div>
          <div className="text-xs font-medium text-slate-500">Yearly gross profit change</div>
          <div className={`mt-1 text-4xl font-semibold tabular-nums ${dGp >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
            {dGp >= 0 ? "+" : "−"}
            {money(Math.abs(dGp))}
          </div>
        </div>
        {cardLift !== null && (
          <div className="text-right text-xs text-slate-500">
            Opportunity card estimate
            <div className="text-sm font-medium tabular-nums text-slate-700">{money(cardLift)}</div>
          </div>
        )}
      </div>
      <table className="w-full text-sm">
        <thead className="text-xs text-slate-500">
          <tr>
            <th className="px-5 py-2 text-left font-medium" />
            <th className="px-5 py-2 text-right font-medium">Today</th>
            <th className="px-5 py-2 text-right font-medium">Scenario</th>
            <th className="px-5 py-2 text-right font-medium">Change</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((x) => (
            <tr key={x.label}>
              <td className="px-5 py-2.5 font-medium">{x.label}</td>
              <td className="px-5 py-2.5 text-right tabular-nums text-slate-600">{x.base}</td>
              <td className="px-5 py-2.5 text-right tabular-nums">{x.next}</td>
              <td className={`px-5 py-2.5 text-right tabular-nums ${x.diff > 0 ? "text-emerald-700" : x.diff < 0 ? "text-rose-700" : "text-slate-500"}`}>
                {x.diff > 0 ? "+" : x.diff < 0 ? "−" : ""}
                {x.fmt(Math.abs(x.diff))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Reach({ r, base, levers }: { r: ScenarioResult; base: ScenarioBase; levers: Levers }) {
  const g = r.guardrails;
  const notes = [
    g.capped && `${g.capped.toLocaleString()} prices stopped at the ${pct(levers.cap, 1)} limit`,
    g.floor && levers.floor !== null && `${g.floor.toLocaleString()} raised to the ${pct(levers.floor, 0)} margin floor`,
    g.kvi && levers.kviShare < 1 && `${g.kvi.toLocaleString()} key-item prices got ${pct(levers.kviShare, 0)} of the increase`,
    g.locked && `${g.locked.toLocaleString()} contract or SPA prices left alone`,
  ].filter(Boolean) as string[];
  return (
    <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Tile label="Accounts with a change" value={`${r.accountsImpacted}`} sub={`of ${Object.keys(base.accounts).length}`} />
      <Tile label="Items with a change" value={`${r.skusImpacted.toLocaleString()}`} sub={`of ${Object.keys(base.items).length.toLocaleString()}`} />
      <Tile label="Prices changed" value={r.linesChanged.toLocaleString()} sub={`of ${r.lines.toLocaleString()}`} />
      <Tile label="Average increase" value={pct(r.avgIncrease)} sub="on the prices that change" />
      {notes.length > 0 && (
        <div className="col-span-full rounded-md bg-slate-100 px-4 py-2.5 text-xs text-slate-600">
          <span className="font-medium text-slate-900">Guardrails: </span>
          {notes.join(" · ")}
        </div>
      )}
    </section>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className="mt-1 text-xl font-semibold tabular-nums">{value}</div>
      <div className="text-xs text-slate-500">{sub}</div>
    </div>
  );
}

function AccountsTable({ r, base, levers }: { r: ScenarioResult; base: ScenarioBase; levers: Levers }) {
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const shown = all ? r.accounts : r.accounts.slice(0, 15);

  return (
    <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
      <div className="p-5 pb-3">
        <h2 className="text-sm font-semibold">Accounts</h2>
        <p className="mt-0.5 text-xs text-slate-500">Biggest gross profit change first. Click an account to see its item prices.</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500">
            <tr>
              <th className="px-5 py-2 text-left font-medium">Account</th>
              <th className="px-3 py-2 text-left font-medium">Rep</th>
              <th className="px-3 py-2 text-right font-medium">12-month sales</th>
              <th className="px-3 py-2 text-right font-medium">Avg price change</th>
              <th className="px-3 py-2 text-right font-medium">GP today</th>
              <th className="px-5 py-2 text-right font-medium">GP change</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {shown.map((a) => {
              const info = base.accounts[a.id];
              const isOpen = open === a.id;
              return (
                <AccountRow
                  key={a.id}
                  name={info.name}
                  rep={info.rep}
                  a={a}
                  open={isOpen}
                  onToggle={() => setOpen(isOpen ? null : a.id)}
                  base={base}
                  levers={levers}
                />
              );
            })}
          </tbody>
        </table>
      </div>
      {r.accounts.length > 15 && (
        <button onClick={() => setAll(!all)} className="w-full border-t border-slate-100 py-2.5 text-sm text-slate-600 hover:bg-slate-50">
          {all ? "Show fewer" : `Show all ${r.accounts.length} accounts`}
        </button>
      )}
    </section>
  );
}

function AccountRow(props: {
  name: string;
  rep: string;
  a: ScenarioResult["accounts"][number];
  open: boolean;
  onToggle: () => void;
  base: ScenarioBase;
  levers: Levers;
}) {
  const { a, base, levers } = props;
  const d = a.newGp - a.baseGp;
  return (
    <>
      <tr onClick={props.onToggle} className="cursor-pointer hover:bg-slate-50">
        <td className="px-5 py-2.5">
          <span className="mr-1.5 inline-block w-3 text-slate-400">{props.open ? "▾" : "▸"}</span>
          {props.name}
        </td>
        <td className="px-3 py-2.5 text-slate-600">{props.rep}</td>
        <td className="px-3 py-2.5 text-right tabular-nums">{money(a.baseRevenue)}</td>
        <td className="px-3 py-2.5 text-right tabular-nums">{pct(a.change, 1, true)}</td>
        <td className="px-3 py-2.5 text-right tabular-nums text-slate-600">{money(a.baseGp)}</td>
        <td className={`px-5 py-2.5 text-right tabular-nums ${d > 0 ? "text-emerald-700" : d < 0 ? "text-rose-700" : ""}`}>
          {d > 0 ? "+" : d < 0 ? "−" : ""}
          {money(Math.abs(d))}
        </td>
      </tr>
      {props.open && (
        <tr>
          <td colSpan={6} className="bg-slate-50 px-5 py-3">
            <ItemPrices accountId={a.id} base={base} levers={levers} />
          </td>
        </tr>
      )}
    </>
  );
}

function ItemPrices({ accountId, base, levers }: { accountId: string; base: ScenarioBase; levers: Levers }) {
  const rows = base.rows
    .filter((r) => r.a === accountId)
    .map((r) => ({ r, res: priceRow(r, base.items[r.s]?.kvi ?? false, levers) }))
    .sort((x, y) => y.r.q * y.r.p - x.r.q * x.r.p);
  return (
    <div className="max-h-80 overflow-auto rounded-md border border-slate-200 bg-white">
      <table className="w-full text-xs">
        <thead className="sticky top-0 bg-white text-slate-500">
          <tr className="border-b border-slate-100">
            <th className="px-3 py-1.5 text-left font-medium">Item</th>
            <th className="px-3 py-1.5 text-right font-medium">Units/yr</th>
            <th className="px-3 py-1.5 text-right font-medium">Cost</th>
            <th className="px-3 py-1.5 text-right font-medium">Price today</th>
            <th className="px-3 py-1.5 text-right font-medium">New price</th>
            <th className="px-3 py-1.5 text-right font-medium">Change</th>
            <th className="px-3 py-1.5 text-right font-medium">New margin</th>
            <th className="px-3 py-1.5 text-left font-medium">Note</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-50">
          {rows.map(({ r, res }) => {
            const f = res.flags;
            const note = [f.locked && (r.src === "spa" ? "SPA" : "Contract"), f.kvi && "Key item", f.floor && "Margin floor", f.capped && "At limit"]
              .filter(Boolean)
              .join(", ");
            return (
              <tr key={r.s}>
                <td className="px-3 py-1.5">{base.items[r.s]?.d}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{r.q.toLocaleString()}</td>
                <td className="px-3 py-1.5 text-right tabular-nums text-slate-500">${r.c.toFixed(2)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">${r.p.toFixed(2)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums font-medium">${res.newPrice.toFixed(2)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{res.change ? pct(res.change, 1, true) : "–"}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{pct((res.newPrice - r.c) / res.newPrice)}</td>
                <td className="px-3 py-1.5 text-slate-500">{note}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
