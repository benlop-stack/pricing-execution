import Link from "next/link";
import { Suspense } from "react";
import { PUBLIC_DEMO } from "@/lib/demo";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in · Pricing Execution" };

export default function LoginPage() {
  return (
    <div className="flex min-h-screen flex-1 items-center justify-center px-6">
      <div className="w-full max-w-sm">
        <div className="text-sm font-semibold tracking-tight">Pricing Execution</div>
        <Suspense>
          <LoginForm />
        </Suspense>
        {PUBLIC_DEMO && (
          <Link href="/opportunities" className="mt-8 block text-center text-sm text-slate-500 hover:text-slate-900">
            Or try the demo without an account →
          </Link>
        )}
      </div>
    </div>
  );
}
