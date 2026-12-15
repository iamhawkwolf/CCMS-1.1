import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AuthForm } from "@/components/auth-form";
import { Logo, Wordmark } from "@/components/topnav";
import { demoModeOn } from "@/lib/demo/mode";
import { demoSignIn } from "../actions-demo";

export const metadata: Metadata = { title: "Banyanroot demo", robots: { index: false, follow: false } };
// The first demo visit builds the sample data, which can take several seconds on a hosted database.
export const maxDuration = 60;

/** The public demo: sample data only, nothing is ever sent to anyone. Not found when the demo is switched off. */
export default function DemoLoginPage() {
  if (!demoModeOn()) notFound();
  return (
    <main className="frame grid place-items-center">
      <div className="glass w-full max-w-md p-8">
        <div className="flex items-center gap-3"><Logo /><Wordmark className="text-xl" /></div>
        <h1 className="h-display mt-4">Banyanroot demo</h1>
        <p className="dim mb-5 mt-1 text-sm">Sign in with the demo login you were given. Look around with sample data. Nothing you do here is real, and nothing is sent to anyone.</p>

        <AuthForm
          action={demoSignIn}
          submit="Sign in to the demo"
          below={<span className="faint text-xs">You will choose Admin, Consultant or Client next.</span>}
          fields={[
            { name: "email", label: "Email", type: "email", autoComplete: "off", placeholder: "Demo email" },
            { name: "password", label: "Password", type: "password", autoComplete: "off" },
          ]}
        />

        <p className="faint mt-5 text-center text-xs">Have an account? <Link href="/login" className="accent font-semibold">Sign in</Link></p>
      </div>
    </main>
  );
}
