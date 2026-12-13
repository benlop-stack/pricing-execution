"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useWorkspace, type Role } from "@/components/workspace/provider";

const ROLES: { value: Role; label: string; help: string }[] = [
  { value: "owner", label: "Owner", help: "Everything, including members and deleting the workspace" },
  { value: "analyst", label: "Analyst", help: "Builds scenarios and guardrails" },
  { value: "manager", label: "Manager", help: "Reviews and approves price changes" },
  { value: "rep", label: "Rep", help: "Reviews changes for their own accounts" },
  { value: "viewer", label: "Viewer", help: "Read only" },
];

interface Member { user_id: string; email: string; role: Role }
interface Invite { id: string; email: string; role: Role; created_at: string; accepted_at: string | null }

export function SettingsView() {
  const { current } = useWorkspace();
  // Re-mount when the workspace changes so the form starts from its values.
  return <Settings key={`${current.id}:${current.name}`} />;
}

function Settings() {
  const { supabase, current, isOwner, user, refresh, select, workspaces } = useWorkspace();
  const router = useRouter();
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [name, setName] = useState(current.name);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    const [m, i] = await Promise.all([
      supabase.from("workspace_members").select("user_id, email, role").eq("workspace_id", current.id).order("email"),
      isOwner
        ? supabase.from("workspace_invites").select("id, email, role, created_at, accepted_at").eq("workspace_id", current.id).is("accepted_at", null).order("created_at")
        : Promise.resolve({ data: [] as Invite[] }),
    ]);
    setMembers((m.data ?? []) as Member[]);
    setInvites((i.data ?? []) as Invite[]);
  }, [supabase, current.id, isOwner]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load members when the workspace changes
    load();
  }, [load]);

  const report = (error: { message: string } | null, ok: string) => setMsg(error ? { ok: false, text: error.message } : { ok: true, text: ok });

  const rename = async (e: React.FormEvent) => {
    e.preventDefault();
    const { error } = await supabase.from("workspaces").update({ name: name.trim() }).eq("id", current.id);
    report(error, "Saved.");
    if (!error) refresh();
  };
  const changeRole = async (userId: string, role: Role) => {
    const { error } = await supabase.from("workspace_members").update({ role }).eq("workspace_id", current.id).eq("user_id", userId);
    report(error, "Role updated.");
    load();
  };
  const remove = async (m: Member) => {
    const self = m.user_id === user.id;
    if (!confirm(self ? `Leave ${current.name}?` : `Remove ${m.email} from ${current.name}?`)) return;
    const { error } = await supabase.from("workspace_members").delete().eq("workspace_id", current.id).eq("user_id", m.user_id);
    report(error, self ? "You left the workspace." : "Removed.");
    if (!error && self) {
      await refresh();
      router.push("/opportunities");
    } else load();
  };
  const cancelInvite = async (id: string) => {
    const { error } = await supabase.from("workspace_invites").delete().eq("id", id);
    report(error, "Invitation cancelled.");
    load();
  };
  const deleteWorkspace = async () => {
    if (prompt(`This deletes ${current.name} and everything saved in it for all members. Type the workspace name to confirm.`) !== current.name) return;
    const { error } = await supabase.from("workspaces").delete().eq("id", current.id);
    if (error) return report(error, "");
    const other = workspaces.find((w) => w.id !== current.id);
    if (other) select(other.id);
    await refresh();
    router.push("/opportunities");
  };

  return (
    <div className="mx-auto max-w-3xl px-6 py-8">
      <h1 className="text-2xl font-semibold tracking-tight">Workspace settings</h1>
      <p className="mt-1 text-sm text-slate-500">
        {current.name} · {current.data_source === "sample" ? "Sample distributor data" : current.data_source === "uploaded" ? "Uploaded data" : "No data yet"}
      </p>
      {msg && (
        <p className={`mt-4 rounded-md px-3 py-2 text-sm ${msg.ok ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-800"}`}>{msg.text}</p>
      )}

      {isOwner && (
        <Section title="Name">
          <form onSubmit={rename} className="flex gap-2">
            <input value={name} onChange={(e) => setName(e.target.value)} className="flex-1 rounded-md border border-slate-200 px-3 py-2 text-sm" />
            <button disabled={!name.trim() || name === current.name} className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-40">
              Save
            </button>
          </form>
        </Section>
      )}

      <Section title={`Members (${members.length})`}>
        <div className="divide-y divide-slate-100 rounded-md border border-slate-200">
          {members.map((m) => (
            <div key={m.user_id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
              <span className="flex-1 truncate">
                {m.email}
                {m.user_id === user.id && <span className="text-slate-400"> (you)</span>}
              </span>
              {isOwner ? (
                <select value={m.role} onChange={(e) => changeRole(m.user_id, e.target.value as Role)} className="rounded-md border border-slate-200 px-2 py-1">
                  {ROLES.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="text-slate-500">{ROLES.find((r) => r.value === m.role)?.label}</span>
              )}
              {(isOwner || m.user_id === user.id) && (
                <button onClick={() => remove(m)} className="text-xs text-slate-500 hover:text-rose-700">
                  {m.user_id === user.id ? "Leave" : "Remove"}
                </button>
              )}
            </div>
          ))}
        </div>
      </Section>

      {isOwner && (
        <Section title="Invite someone">
          <InviteForm onDone={(err) => { report(err, "Invitation saved."); load(); }} />
          {invites.length > 0 && (
            <div className="mt-4">
              <div className="text-xs font-medium text-slate-500">Waiting to join</div>
              <div className="mt-1 divide-y divide-slate-100 rounded-md border border-slate-200">
                {invites.map((i) => (
                  <div key={i.id} className="flex items-center gap-3 px-4 py-2 text-sm">
                    <span className="flex-1 truncate">{i.email}</span>
                    <span className="text-slate-500">{ROLES.find((r) => r.value === i.role)?.label}</span>
                    <button onClick={() => cancelInvite(i.id)} className="text-xs text-slate-500 hover:text-rose-700">
                      Cancel
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Section>
      )}

      {isOwner && (
        <Section title="Delete workspace">
          <p className="text-sm text-slate-600">Removes the workspace and everything saved in it, for every member.</p>
          <button onClick={deleteWorkspace} className="mt-3 rounded-md border border-rose-200 px-4 py-2 text-sm font-medium text-rose-700 hover:bg-rose-50">
            Delete {current.name}
          </button>
        </Section>
      )}
    </div>
  );
}

function InviteForm({ onDone }: { onDone: (error: { message: string } | null) => void }) {
  const { supabase, current, user } = useWorkspace();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("analyst");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const { error } = await supabase
      .from("workspace_invites")
      .insert({ workspace_id: current.id, email: email.trim().toLowerCase(), role, invited_by: user.id });
    onDone(error?.code === "23505" ? { message: "That email is already invited." } : error);
    if (!error) setEmail("");
  };

  return (
    <form onSubmit={submit}>
      <div className="flex flex-wrap gap-2">
        <input
          type="email"
          required
          placeholder="name@company.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="min-w-56 flex-1 rounded-md border border-slate-200 px-3 py-2 text-sm"
        />
        <select value={role} onChange={(e) => setRole(e.target.value as Role)} className="rounded-md border border-slate-200 px-2 py-2 text-sm">
          {ROLES.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </select>
        <button className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white">Invite</button>
      </div>
      <p className="mt-2 text-xs text-slate-500">
        {ROLES.find((r) => r.value === role)?.help}. No email is sent yet: send them this site&apos;s address. When they create an account with this
        email and confirm it, they join automatically.
      </p>
    </form>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="text-sm font-semibold">{title}</h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}
