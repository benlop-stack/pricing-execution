"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useWorkspace } from "./workspace/provider";

const NAV = [
  { href: "/opportunities", label: "Opportunities", ready: true },
  { href: "/scenarios", label: "Scenarios", ready: true },
  { href: "#", label: "Approvals", ready: false },
  { href: "#", label: "Price sheets", ready: false },
  { href: "#", label: "Realization", ready: false },
];
const ROLE_LABEL = { owner: "Owner", analyst: "Analyst", manager: "Manager", rep: "Rep", viewer: "Viewer" } as const;

export function Sidebar() {
  const path = usePathname();
  const router = useRouter();
  const { workspaces, current, select, user, signOut, demo } = useWorkspace();

  return (
    <aside className="hidden md:flex w-60 shrink-0 flex-col border-r border-slate-200 bg-white">
      <div className="px-4 pt-5 pb-4 border-b border-slate-200">
        <div className="px-1 text-sm font-semibold tracking-tight">Pricing Execution</div>
        {demo ? (
          <div className="mt-3 rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 text-sm">{current.name}</div>
        ) : (
          <label className="mt-3 block">
            <span className="sr-only">Workspace</span>
            <select
              value={current.id}
              onChange={(e) => (e.target.value === "__new" ? router.push("/settings/new") : select(e.target.value))}
              className="w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 text-sm"
            >
              {workspaces.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
              <option value="__new">+ New workspace…</option>
            </select>
          </label>
        )}
        <div className="mt-1.5 px-1 text-xs text-slate-500">
          {demo ? "Demo" : ROLE_LABEL[current.role]}
          {current.data_source === "sample" && " · Sample data"}
        </div>
      </div>
      <nav className="flex flex-col gap-0.5 p-3 text-sm">
        {NAV.map((n) =>
          n.ready ? (
            <Link
              key={n.label}
              href={n.href}
              className={`rounded-md px-3 py-2 font-medium ${
                path.startsWith(n.href) ? "bg-slate-100 text-slate-900" : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              }`}
            >
              {n.label}
            </Link>
          ) : (
            <span key={n.label} className="flex items-center justify-between rounded-md px-3 py-2 text-slate-400">
              {n.label}
              <span className="text-[10px] uppercase tracking-wide">Soon</span>
            </span>
          ),
        )}
      </nav>
      {demo ? (
        <div className="mt-auto border-t border-slate-200 p-4 text-xs text-slate-500">
          Made-up data. Your changes stay in this browser.
          <Link href="/login" className="mt-2 block font-medium text-slate-900 hover:underline">
            Sign in
          </Link>
        </div>
      ) : (
      <div className="mt-auto border-t border-slate-200 p-3 text-sm">
        <Link
          href="/settings"
          className={`block rounded-md px-3 py-2 font-medium ${
            path === "/settings" ? "bg-slate-100 text-slate-900" : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
          }`}
        >
          Workspace settings
        </Link>
        <div className="mt-2 truncate px-3 text-xs text-slate-500" title={user.email}>
          {user.email}
        </div>
        <button onClick={signOut} className="px-3 py-1 text-xs text-slate-500 hover:text-slate-900">
          Sign out
        </button>
      </div>
      )}
    </aside>
  );
}
