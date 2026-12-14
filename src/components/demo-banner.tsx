"use client";

import Link from "next/link";
import { useWorkspace } from "./workspace/provider";

/** A thin strip on every page of the public demo, so nobody mistakes it for real data. */
export function DemoBanner() {
  const { demo } = useWorkspace();
  if (!demo) return null;
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-xs text-amber-900">
      <span>
        <span className="font-semibold">Demo</span> with a made-up electrical and HVAC distributor. Explore freely: your changes stay in this browser.
      </span>
      <Link href="/login" className="font-medium underline underline-offset-2 md:hidden">
        Sign in
      </Link>
    </div>
  );
}
