"use client";

import { useRouter } from "next/navigation";
import { NewWorkspaceForm, useWorkspace } from "@/components/workspace/provider";

export function NewWorkspace() {
  const { supabase, refresh, select } = useWorkspace();
  const router = useRouter();
  return (
    <div className="mx-auto max-w-md px-6 py-12">
      <h1 className="text-2xl font-semibold tracking-tight">New workspace</h1>
      <p className="mt-1 text-sm text-slate-500">One workspace per client. Only people you invite can see it.</p>
      <div className="mt-6 rounded-lg border border-slate-200 bg-white p-5">
        <NewWorkspaceForm
          supabase={supabase}
          onCreated={async (id) => {
            await refresh();
            select(id);
            router.push("/opportunities");
          }}
        />
      </div>
    </div>
  );
}
