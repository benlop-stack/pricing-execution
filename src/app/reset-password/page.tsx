import { ResetPasswordForm } from "./reset-form";

export const metadata = { title: "New password · Pricing Execution" };

export default function ResetPasswordPage() {
  return (
    <div className="flex min-h-screen flex-1 items-center justify-center px-6">
      <div className="w-full max-w-sm">
        <div className="text-sm font-semibold tracking-tight">Pricing Execution</div>
        <ResetPasswordForm />
      </div>
    </div>
  );
}
