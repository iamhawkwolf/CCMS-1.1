import type { Metadata } from "next";
import Link from "next/link";
import { AuthForm } from "@/components/auth-form";
import { Logo, Wordmark } from "@/components/topnav";
import { signupOpen } from "@/lib/demo/mode";
import { login } from "../actions-auth";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ reset?: string }> }) {
  const { reset } = await searchParams;
  return (
    <main className="frame grid place-items-center">
      <div className="glass w-full max-w-md p-8">
        <div className="flex items-center gap-3"><Logo /><Wordmark className="text-xl" /></div>
        <h1 className="h-display mt-4">Welcome back</h1>
        <p className="dim mb-6 mt-1 text-sm">One login for every client company you run.</p>
        {reset === "1" && <p role="status" className="glass-flat mb-4 px-4 py-3 text-sm">Your password was changed. Sign in with the new one.</p>}
        <AuthForm
          action={login}
          submit="Sign in"
          fields={[
            { name: "email", label: "Email", type: "email", autoComplete: "email", placeholder: "you@consultancy.in" },
            { name: "password", label: "Password", type: "password", autoComplete: "current-password" },
          ]}
          below={<Link href="/forgot" className="accent text-sm font-semibold">Forgot your password?</Link>}
          alt={signupOpen() ? { text: "New here?", href: "/signup", label: "Create your consultancy" } : undefined}
        />
      </div>
    </main>
  );
}
