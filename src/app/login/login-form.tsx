"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";

type Mode = "signin" | "signup" | "forgot";
const TITLE: Record<Mode, string> = { signin: "Sign in", signup: "Create an account", forgot: "Reset your password" };

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next");
  const target = next && next.startsWith("/") && !next.startsWith("//") ? next : "/opportunities";

  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(params.get("error"));
  const [notice, setNotice] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = supabaseBrowser();
    setBusy(true);
    setError(null);
    setNotice(null);
    const origin = window.location.origin;
    if (mode === "signin") {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) setError(error.message === "Email not confirmed" ? "Confirm your email first: check your inbox for the link." : error.message);
      else {
        router.replace(target);
        router.refresh();
        return;
      }
    } else if (mode === "signup") {
      const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: `${origin}/auth/confirm` } });
      if (error) setError(error.message);
      else if (data.session) {
        router.replace(target);
        return;
      } else setNotice(`We sent a confirmation link to ${email}. Open it in this browser to finish signing up.`);
    } else {
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${origin}/auth/confirm?next=/reset-password` });
      if (error) setError(error.message);
      else setNotice(`If ${email} has an account, a link to set a new password is on its way.`);
    }
    setBusy(false);
  };

  const switchTo = (m: Mode) => {
    setMode(m);
    setError(null);
    setNotice(null);
  };

  return (
    <div className="mt-6 rounded-lg border border-slate-200 bg-white p-6">
      <h1 className="text-lg font-semibold">{TITLE[mode]}</h1>
      <form onSubmit={submit} className="mt-4 flex flex-col gap-3">
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Email
          <input
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="rounded-md border border-slate-200 px-3 py-2 font-normal"
          />
        </label>
        {mode !== "forgot" && (
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Password
            <input
              type="password"
              required
              minLength={mode === "signup" ? 10 : undefined}
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="rounded-md border border-slate-200 px-3 py-2 font-normal"
            />
            {mode === "signup" && <span className="text-xs font-normal text-slate-500">At least 10 characters.</span>}
          </label>
        )}
        {error && <p className="text-sm text-rose-700">{error}</p>}
        {notice && <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</p>}
        <button disabled={busy} className="mt-1 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
          {busy ? "One moment…" : mode === "signin" ? "Sign in" : mode === "signup" ? "Create account" : "Send reset link"}
        </button>
      </form>
      <div className="mt-4 flex flex-wrap justify-between gap-2 text-sm text-slate-500">
        {mode === "signin" ? (
          <>
            <button onClick={() => switchTo("signup")} className="hover:text-slate-900">
              Create an account
            </button>
            <button onClick={() => switchTo("forgot")} className="hover:text-slate-900">
              Forgot password?
            </button>
          </>
        ) : (
          <button onClick={() => switchTo("signin")} className="hover:text-slate-900">
            ← Back to sign in
          </button>
        )}
      </div>
    </div>
  );
}
