import type { Metadata } from "next";
import { PausedCard } from "@/components/paused-card";
import { consultancyPaused } from "@/lib/owner/paused";
import Link from "next/link";
import { db } from "@/lib/db";
import { lookupInvite } from "@/lib/team/service";
import { AuthForm } from "@/components/auth-form";
import { Logo, Wordmark } from "@/components/topnav";
import { acceptInviteAction } from "../actions";

export const metadata: Metadata = { title: "Accept invitation", robots: { index: false }, referrer: "no-referrer" };

const WHY = {
  invalid: ["This link is not valid", "Check that you copied the whole link, or ask for a new one."],
  expired: ["This invitation has expired", "Invitations last 7 days. Ask your admin to send a new link."],
  accepted: ["This invitation was already used", "Sign in with the password you chose."],
  revoked: ["This invitation was cancelled", "Ask your admin to send a new link."],
} as const;

const ROLE = { ADMIN: "an admin", CONSULTANT: "a consultant", CLIENT_USER: "a client user" } as const;

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const found = await lookupInvite(db, token);
  if (found.ok && (await consultancyPaused((await db.invite.findUnique({ where: { id: found.invite.id }, select: { consultancyId: true } }))?.consultancyId ?? ""))) return <PausedCard />;

  return (
    <main className="frame grid place-items-center">
      <div className="glass w-full max-w-md p-8">
        <div className="flex items-center gap-3"><Logo /><Wordmark className="text-xl" /></div>
        {found.ok ? (
          <>
            <h1 className="h-display mt-4">Join {found.invite.consultancyName}</h1>
            <p className="dim mb-6 mt-1 text-sm">
              You are invited as {ROLE[found.invite.role]}{found.invite.clientName ? ` for ${found.invite.clientName}` : ""}. Your sign-in email will be <strong>{found.invite.email}</strong>. Choose a password to finish.
            </p>
            <AuthForm
              action={acceptInviteAction.bind(null, token)}
              submit="Create my login"
              fields={[
                { name: "name", label: "Your name", autoComplete: "name", defaultValue: found.invite.name },
                { name: "password", label: "Password (8+ characters)", type: "password", autoComplete: "new-password" },
                { name: "confirm", label: "Repeat password", type: "password", autoComplete: "new-password" },
              ]}
            />
          </>
        ) : (
          <>
            <h1 className="h-display mt-4">{WHY[found.reason][0]}</h1>
            <p className="dim mb-6 mt-1 text-sm">{WHY[found.reason][1]}</p>
            <Link href="/login" className="btn btn-primary">Go to sign in</Link>
          </>
        )}
      </div>
    </main>
  );
}
