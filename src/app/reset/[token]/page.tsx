import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { lookupReset } from "@/lib/auth/reset-service";
import { RESET_WHY } from "@/lib/auth/reset";
import { AuthForm } from "@/components/auth-form";
import { Logo, Wordmark } from "@/components/topnav";
import { resetPassword } from "../../actions-reset";

// The link is a secret: keep it out of search engines and out of the Referer header.
export const metadata: Metadata = { title: "Choose a new password", robots: { index: false }, referrer: "no-referrer" };

export default async function ResetPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const found = await lookupReset(db, token);
  return (
    <main className="frame grid place-items-center">
      <div className="glass w-full max-w-md p-8">
        <div className="flex items-center gap-3"><Logo /><Wordmark className="text-xl" /></div>
        {found.ok ? (
          <>
            <h1 className="h-display mt-4">Choose a new password</h1>
            <p className="dim mb-6 mt-1 text-sm">Hello {found.name}. You will be signed out on all your devices when you save.</p>
            <AuthForm
              action={resetPassword.bind(null, token)}
              submit="Save new password"
              fields={[
                { name: "password", label: "New password (8+ characters)", type: "password", autoComplete: "new-password" },
                { name: "confirm", label: "Repeat new password", type: "password", autoComplete: "new-password" },
              ]}
            />
          </>
        ) : (
          <>
            <h1 className="h-display mt-4">{RESET_WHY[found.reason][0]}</h1>
            <p className="dim mb-6 mt-1 text-sm">{RESET_WHY[found.reason][1]}</p>
            <div className="flex gap-2"><Link href="/forgot" className="btn btn-primary">Get a new link</Link><Link href="/login" className="btn">Sign in</Link></div>
          </>
        )}
      </div>
    </main>
  );
}
