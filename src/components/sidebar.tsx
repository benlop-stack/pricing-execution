"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV = [
  { href: "/opportunities", label: "Opportunities", ready: true },
  { href: "/scenarios", label: "Scenarios", ready: true },
  { href: "#", label: "Approvals", ready: false },
  { href: "#", label: "Price sheets", ready: false },
  { href: "#", label: "Realization", ready: false },
];

export function Sidebar() {
  const path = usePathname();
  return (
    <aside className="hidden md:flex w-56 shrink-0 flex-col border-r border-slate-200 bg-white">
      <div className="px-5 py-5 border-b border-slate-200">
        <div className="text-sm font-semibold tracking-tight">Pricing Execution</div>
        <div className="mt-1 text-xs text-slate-500">Sample: Electrical &amp; HVAC distributor</div>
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
    </aside>
  );
}
