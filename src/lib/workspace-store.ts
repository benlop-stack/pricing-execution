import type { SupabaseClient } from "@supabase/supabase-js";

/** Where a workspace keeps what people change: dismissed cards and scenario levers. */
export interface WorkspaceStore {
  dismissed(): Promise<string[]>;
  setDismissed(key: string, on: boolean): Promise<string | null>;
  levers(scenarioKey: string): Promise<Record<string, unknown> | null>;
  saveLevers(scenarioKey: string, levers: object): Promise<string | null>;
}

/** Saved in the database, shared by the workspace's members. */
export function databaseStore(supabase: SupabaseClient, workspaceId: string): WorkspaceStore {
  return {
    async dismissed() {
      const { data } = await supabase
        .from("opportunity_states")
        .select("opportunity_key")
        .eq("workspace_id", workspaceId)
        .eq("status", "dismissed");
      return (data ?? []).map((r) => r.opportunity_key as string);
    },
    async setDismissed(key, on) {
      const { error } = on
        ? await supabase.from("opportunity_states").upsert({ workspace_id: workspaceId, opportunity_key: key, status: "dismissed" })
        : await supabase.from("opportunity_states").delete().eq("workspace_id", workspaceId).eq("opportunity_key", key);
      return error?.message ?? null;
    },
    async levers(scenarioKey) {
      const { data } = await supabase
        .from("scenario_settings")
        .select("levers")
        .eq("workspace_id", workspaceId)
        .eq("scenario_key", scenarioKey)
        .maybeSingle();
      return (data?.levers as Record<string, unknown>) ?? null;
    },
    async saveLevers(scenarioKey, levers) {
      const { error } = await supabase.from("scenario_settings").upsert({ workspace_id: workspaceId, scenario_key: scenarioKey, levers });
      return error?.message ?? null;
    },
  };
}

/** Saved in this browser only (public demo). */
export function browserStore(prefix = "pe.demo"): WorkspaceStore {
  const read = <T,>(k: string, fallback: T): T => {
    try {
      const v = localStorage.getItem(`${prefix}.${k}`);
      return v ? (JSON.parse(v) as T) : fallback;
    } catch {
      return fallback;
    }
  };
  const write = (k: string, v: unknown) => {
    try {
      localStorage.setItem(`${prefix}.${k}`, JSON.stringify(v));
      return null;
    } catch {
      return "This browser doesn't allow saving.";
    }
  };
  return {
    async dismissed() {
      return read<string[]>("dismissed", []);
    },
    async setDismissed(key, on) {
      const cur = read<string[]>("dismissed", []).filter((k) => k !== key);
      return write("dismissed", on ? [...cur, key] : cur);
    },
    async levers(scenarioKey) {
      return read<Record<string, unknown> | null>(`levers.${scenarioKey}`, null);
    },
    async saveLevers(scenarioKey, levers) {
      return write(`levers.${scenarioKey}`, levers);
    },
  };
}
