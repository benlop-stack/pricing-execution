import { Suspense } from "react";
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
      </div>
    </div>
  );
}
