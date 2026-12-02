import type { Metadata } from "next";
import { ForgotForm } from "@/components/forgot-form";
import { Logo, Wordmark } from "@/components/topnav";
import { requestPasswordReset } from "../actions-reset";

export const metadata: Metadata = { title: "Forgot password" };

export default function ForgotPage() {
  return (
    <main className="frame grid place-items-center">
      <div className="glass w-full max-w-md p-8">
        <div className="flex items-center gap-3"><Logo /><Wordmark className="text-xl" /></div>
        <h1 className="h-display mt-4">Forgot your password?</h1>
        <p className="dim mb-6 mt-1 text-sm">Enter your sign-in email and we will send you a link to choose a new one.</p>
        <ForgotForm action={requestPasswordReset} />
      </div>
    </main>
  );
}
