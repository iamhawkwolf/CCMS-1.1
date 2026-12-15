import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PendingButton } from "@/components/loading";
import { Logo, Wordmark } from "@/components/topnav";
import { getCtx } from "@/lib/auth/context";
import { DEMO_LOGINS, demoModeOn } from "@/lib/demo/mode";
import { demoLogin } from "../../actions-demo";

export const metadata: Metadata = { title: "Choose how to explore", robots: { index: false, follow: false } };

/** After the demo sign-in: pick whether to look around as the admin, a consultant or a client. */
export default async function ChoosePage() {
  if (!demoModeOn()) notFound();
  const me = await getCtx();
  if (!me?.isDemo) redirect("/demologin");
  return (
    <main className="frame grid place-items-center">
      <div className="glass w-full max-w-md p-8">
        <div className="flex items-center gap-3"><Logo /><Wordmark className="text-xl" /></div>
        <h1 className="h-display mt-4">How do you want to explore?</h1>
        <p className="dim mb-5 mt-1 text-sm">Pick who you want to be in the demo. You can come back and pick another.</p>
        <div className="grid gap-2">
          {Object.entries(DEMO_LOGINS).map(([role, d]) => (
            <form key={role} action={demoLogin}>
              <input type="hidden" name="as" value={role} />
              <PendingButton className="btn w-full justify-between" pendingText="Opening the demo..." overlay="Opening the demo" overlayHint="This can take a little while."><span>Explore as {d.label}</span><span className="faint text-xs">{d.blurb}</span></PendingButton>
            </form>
          ))}
        </div>
      </div>
    </main>
  );
}
