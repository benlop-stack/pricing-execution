"use client";

import { useEffect, useMemo, useState } from "react";
import { KIND_LABEL, type Opportunity, type OpportunityKind } from "@/lib/discovery/types";
import { money } from "@/lib/format";
import { KIND_STYLE } from "@/lib/kind-style";
import { OpportunityCard } from "./opportunity-card";
import { useWorkspace } from "./workspace/provider";

type SortBy = "lift" | "confidence" | "expected";

export function OpportunityBoard({ opportunities }: { opportunities: Opportunity[] }) {
  const [kind, setKind] = useState<OpportunityKind | "all">("all");
  const [sortBy, setSortBy] = useState<SortBy>("lift");
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [showDismissed, setShowDismissed] = useState(false);

  const { supabase, current, canEdit } = useWorkspace();
  const [saveError, setSaveError] = useState<string | null>(null);

  // Dismissals are saved per workspace (by the opportunity's stable key) and shared by its members.
  useEffect(() => {
    let live = true;
    supabase
      .from("opportunity_states")
      .select("opportunity_key")
      .eq("workspace_id", current.id)
      .eq("status", "dismissed")
      .then(({ data }) => live && setDismissed((data ?? []).map((r) => r.opportunity_key)));
    return () => {
      live = false;
    };
  }, [supabase, current.id]);
  const toggleDismiss = async (key: string) => {
    const was = dismissed.includes(key);
    setDismissed(was ? dismissed.filter((x) => x !== key) : [...dismissed, key]);
    const { error } = was
      ? await supabase.from("opportunity_states").delete().eq("workspace_id", current.id).eq("opportunity_key", key)
      : await supabase.from("opportunity_states").upsert({ workspace_id: current.id, opportunity_key: key, status: "dismissed" });
    if (error) {
      setDismissed(dismissed); // undo
      setSaveError(error.message);
    }
  };

  const totals = useMemo(() => {
    const t = new Map<OpportunityKind, { n: number; lift: number }>();
    for (const o of opportunities) {
      if (dismissed.includes(o.key)) continue;
      const x = t.get(o.kind) ?? { n: 0, lift: 0 };
      t.set(o.kind, { n: x.n + 1, lift: x.lift + o.projectedGpLift });
    }
    return t;
  }, [opportunities, dismissed]);

  const visible = opportunities
    .filter((o) => (kind === "all" || o.kind === kind) && dismissed.includes(o.key) === showDismissed)
    .sort((a, b) =>
      sortBy === "lift"
        ? b.projectedGpLift - a.projectedGpLift
        : sortBy === "confidence"
          ? b.confidence - a.confidence
          : b.projectedGpLift * b.confidence - a.projectedGpLift * a.confidence,
    );

  const kinds = Object.keys(KIND_LABEL) as OpportunityKind[];
  const activeTotal = [...totals.values()].reduce((s, t) => s + t.lift, 0);

  return (
    <section className="mt-8">
      <div className="flex flex-wrap items-center gap-2">
        <Chip active={kind === "all"} onClick={() => setKind("all")}>
          All <span className="text-slate-400">{money(activeTotal, true)}</span>
        </Chip>
        {kinds.map((k) => (
          <Chip key={k} active={kind === k} onClick={() => setKind(k)}>
            <span className={`h-2 w-2 rounded-full ${KIND_STYLE[k].dot}`} />
            {KIND_LABEL[k]}
            <span className="text-slate-400">
              {totals.get(k)?.n ?? 0} · {money(totals.get(k)?.lift ?? 0, true)}
            </span>
          </Chip>
        ))}
        <div className="ml-auto flex items-center gap-3 text-sm">
          <label className="flex items-center gap-2 text-slate-500">
            Sort by
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortBy)}
              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-slate-900"
            >
              <option value="lift">Yearly GP gain</option>
              <option value="expected">Gain × confidence</option>
              <option value="confidence">Confidence</option>
            </select>
          </label>
          <button
            onClick={() => setShowDismissed(!showDismissed)}
            className="text-slate-500 underline-offset-2 hover:underline"
          >
            {showDismissed ? "Back to open" : `Dismissed (${dismissed.length})`}
          </button>
        </div>
      </div>

      {saveError && <p className="mt-3 rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-800">Couldn&apos;t save: {saveError}</p>}
      <div className="mt-4 flex flex-col gap-3">
        {visible.map((o) => (
          <OpportunityCard key={o.key} o={o} dismissed={dismissed.includes(o.key)} canDismiss={canEdit} onDismiss={() => toggleDismiss(o.key)} />
        ))}
        {!visible.length && (
          <div className="rounded-lg border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500">
            {showDismissed ? "Nothing dismissed." : "No open opportunities of this kind."}
          </div>
        )}
      </div>
    </section>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition ${
        active ? "border-slate-900 bg-slate-900 text-white [&_.text-slate-400]:text-slate-300" : "border-slate-200 bg-white hover:border-slate-300"
      }`}
    >
      {children}
    </button>
  );
}
