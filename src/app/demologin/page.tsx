import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AuthForm } from "@/components/auth-form";
import { PendingButton } from "@/components/loading";
import { Logo, Wordmark } from "@/components/topnav";
import { DEMO_LOGINS, DEMO_PUBLIC_PASSWORD, demoModeOn } from "@/lib/demo/mode";
import { demoLogin } from "../actions-demo";
import { login } from "../actions-auth";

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
        <p className="dim mb-5 mt-1 text-sm">Look around with sample data. Nothing you do here is real, and nothing is sent to anyone.</p>

        <div className="glass-flat mb-4 px-4 py-3 text-sm">
          <p className="font-semibold">Demo sign-in</p>
          <p className="mt-1">Email: <span className="font-mono">{DEMO_LOGINS.admin.email}</span></p>
          <p>Password: <span className="font-mono">{DEMO_PUBLIC_PASSWORD}</span></p>
        </div>
        <AuthForm
          action={login}
          submit="Sign in to the demo"
          fields={[
            { name: "email", label: "Email", type: "email", autoComplete: "off", defaultValue: DEMO_LOGINS.admin.email },
            { name: "password", label: "Password", type: "password", autoComplete: "off" },
          ]}
        />

        <section className="mt-6 border-t pt-5" style={{ borderColor: "var(--line)" }} aria-labelledby="demo-h">
          <h2 id="demo-h" className="h-section">Or open it in one click</h2>
          <p className="dim mb-3 mt-1 text-sm">No password. Pick who you want to be.</p>
          <div className="grid gap-2">
            {Object.entries(DEMO_LOGINS).map(([role, d]) => (
              <form key={role} action={demoLogin}>
                <input type="hidden" name="as" value={role} />
                <PendingButton className="btn w-full justify-between" pendingText="Opening the demo..." overlay="Opening the demo" overlayHint="The first visit builds the sample data and can take a little while."><span>Explore as {d.label}</span><span className="faint text-xs">{d.blurb}</span></PendingButton>
              </form>
            ))}
          </div>
        </section>
        <p className="faint mt-5 text-center text-xs">Have an account? <Link href="/login" className="accent font-semibold">Sign in</Link></p>
      </div>
    </main>
  );
}
