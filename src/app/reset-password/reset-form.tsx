"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";

/** Reached from the password-reset email (the link signs the user in first). */
export function ResetPasswordForm() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabaseBrowser().auth.updateUser({ password });
    setBusy(false);
    if (error) setError(error.message.includes("session") ? "This link has expired. Ask for a new one from the sign-in page." : error.message);
    else router.replace("/opportunities");
  };

  return (
    <form onSubmit={submit} className="mt-6 flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-6">
      <h1 className="text-lg font-semibold">Choose a new password</h1>
      <input
        type="password"
        required
        minLength={10}
        autoComplete="new-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        className="rounded-md border border-slate-200 px-3 py-2 text-sm"
      />
      <span className="text-xs text-slate-500">At least 10 characters.</span>
      {error && <p className="text-sm text-rose-700">{error}</p>}
      <button disabled={busy} className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
        {busy ? "Saving…" : "Save and continue"}
      </button>
    </form>
  );
}
