"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseBrowser } from "@/lib/supabase/client";
import { DEMO_WORKSPACE, PUBLIC_DEMO } from "@/lib/demo";
import { browserStore, databaseStore, type WorkspaceStore } from "@/lib/workspace-store";

export type Role = "owner" | "analyst" | "manager" | "rep" | "viewer";
export interface Workspace {
  id: string;
  name: string;
  industry: string | null;
  data_source: "sample" | "uploaded" | "none";
  role: Role;
}
interface Ctx {
  supabase: SupabaseClient;
  user: { id: string; email: string };
  workspaces: Workspace[];
  current: Workspace;
  select: (id: string) => void;
  refresh: () => Promise<void>;
  canEdit: boolean;
  isOwner: boolean;
  signOut: () => Promise<void>;
  /** Signed-out visitor looking at the public demo. */
  demo: boolean;
  store: WorkspaceStore;
}

const WorkspaceContext = createContext<Ctx | null>(null);
const CURRENT_KEY = "pe.workspace";

export function useWorkspace(): Ctx {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error("useWorkspace must be used inside <WorkspaceProvider>");
  return ctx;
}

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const supabase = supabaseBrowser();
  const router = useRouter();
  const [user, setUser] = useState<Ctx["user"] | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[] | null>(null);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [demo, setDemo] = useState(false);

  const load = useCallback(async () => {
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) {
      if (!PUBLIC_DEMO) return router.replace("/login");
      setDemo(true);
      setUser({ id: "demo", email: "" });
      setWorkspaces([{ ...DEMO_WORKSPACE }]);
      setCurrentId(DEMO_WORKSPACE.id);
      return;
    }
    setDemo(false);
    setUser({ id: auth.user.id, email: auth.user.email ?? "" });
    await supabase.rpc("accept_invites"); // join any workspace this email was invited to
    const { data, error } = await supabase
      .from("workspace_members")
      .select("role, workspaces (id, name, industry, data_source)")
      .eq("user_id", auth.user.id);
    if (error) {
      setError(error.message);
      return;
    }
    type MemberRow = { role: Role; workspaces: Omit<Workspace, "role"> | null };
    const list = ((data ?? []) as unknown as MemberRow[])
      .filter((r) => r.workspaces)
      .map((r) => ({ ...r.workspaces!, role: r.role }))
      .sort((a, b) => a.name.localeCompare(b.name));
    setWorkspaces(list);
    setCurrentId((cur) => {
      const saved = cur ?? localStorage.getItem(CURRENT_KEY);
      return list.find((w) => w.id === saved)?.id ?? list[0]?.id ?? null;
    });
  }, [supabase, router]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial load from Supabase
    load();
  }, [load]);

  const select = (id: string) => {
    setCurrentId(id);
    localStorage.setItem(CURRENT_KEY, id);
  };
  const signOut = async () => {
    await supabase.auth.signOut();
    localStorage.removeItem(CURRENT_KEY);
    router.replace("/login");
    router.refresh();
  };

  const storeId = demo ? null : (workspaces?.find((w) => w.id === currentId) ?? workspaces?.[0])?.id;
  const store = useMemo(() => (storeId ? databaseStore(supabase, storeId) : browserStore()), [supabase, storeId]);

  if (error) return <FullPage>Couldn&apos;t load your workspaces: {error}</FullPage>;
  if (!user || !workspaces) return <FullPage>Loading…</FullPage>;
  if (!workspaces.length) return <FirstWorkspace supabase={supabase} email={user.email} onCreated={load} signOut={signOut} />;

  const current = workspaces.find((w) => w.id === currentId) ?? workspaces[0];
  return (
    <WorkspaceContext.Provider
      value={{
        supabase,
        user,
        workspaces,
        current,
        select,
        refresh: load,
        canEdit: ["owner", "analyst", "manager"].includes(current.role),
        isOwner: current.role === "owner",
        signOut,
        demo,
        store,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}

function FullPage({ children }: { children: React.ReactNode }) {
  return <div className="flex min-h-screen flex-1 items-center justify-center text-sm text-slate-500">{children}</div>;
}

/** Shown to a signed-in user who belongs to no workspace yet. */
function FirstWorkspace(props: { supabase: SupabaseClient; email: string; onCreated: () => Promise<void>; signOut: () => Promise<void> }) {
  return (
    <div className="flex min-h-screen flex-1 items-center justify-center px-6">
      <div className="w-full max-w-md">
        <h1 className="text-2xl font-semibold tracking-tight">Welcome</h1>
        <p className="mt-2 text-sm text-slate-600">
          You&apos;re signed in as <span className="font-medium">{props.email}</span> but aren&apos;t in a workspace yet. Create one to start. If
          someone invited you, ask them to check the email they used.
        </p>
        <div className="mt-6 rounded-lg border border-slate-200 bg-white p-5">
          <NewWorkspaceForm supabase={props.supabase} onCreated={() => props.onCreated()} />
        </div>
        <button onClick={props.signOut} className="mt-4 text-sm text-slate-500 hover:text-slate-900">
          Sign out
        </button>
      </div>
    </div>
  );
}

export function NewWorkspaceForm({ supabase, onCreated }: { supabase: SupabaseClient; onCreated: (id: string) => void }) {
  const [name, setName] = useState("");
  const [industry, setIndustry] = useState("");
  const [sample, setSample] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { data, error } = await supabase
      .from("workspaces")
      .insert({ name: name.trim(), industry: industry.trim() || null, data_source: sample ? "sample" : "none" })
      .select("id")
      .single();
    setBusy(false);
    if (error) return setError(error.message);
    localStorage.setItem(CURRENT_KEY, data.id);
    onCreated(data.id);
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Workspace name
        <input
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Acme Supply"
          className="rounded-md border border-slate-200 px-3 py-2 font-normal"
        />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Industry <span className="font-normal text-slate-500">(optional)</span>
        <input
          value={industry}
          onChange={(e) => setIndustry(e.target.value)}
          placeholder="e.g. Electrical distribution"
          className="rounded-md border border-slate-200 px-3 py-2 font-normal"
        />
      </label>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={sample} onChange={(e) => setSample(e.target.checked)} />
        <span>
          <span className="font-medium">Use the sample distributor data</span>
          <span className="block text-xs text-slate-500">For demos and training. Leave unchecked for a real client; uploading their data comes next.</span>
        </span>
      </label>
      {error && <p className="text-sm text-rose-700">{error}</p>}
      <button disabled={busy || !name.trim()} className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
        {busy ? "Creating…" : "Create workspace"}
      </button>
    </form>
  );
}

/** Shows children only for workspaces that have data; otherwise explains what's next. */
export function RequiresData({ children }: { children: React.ReactNode }) {
  const { current } = useWorkspace();
  if (current.data_source === "sample") return <>{children}</>;
  return (
    <div className="mx-auto max-w-2xl px-6 py-24 text-center">
      <h1 className="text-xl font-semibold">No pricing data in {current.name} yet</h1>
      <p className="mt-2 text-sm text-slate-600">
        Uploading a client&apos;s items, customers and invoices is the next feature. Until then, opportunities and scenarios are available in
        workspaces that use the sample data.
      </p>
    </div>
  );
}
