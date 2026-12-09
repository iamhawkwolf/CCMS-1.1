import type { Metadata } from "next";
import { PausedCard } from "@/components/paused-card";
import { consultancyPaused } from "@/lib/owner/paused";
import { db } from "@/lib/db";
import { logoSrc, safeBrandColor } from "@/lib/account/logo";
import { lookupAck } from "@/lib/hr/policy-service";
import { ActionForm } from "@/components/action-form";
import { BrandMark } from "@/components/brand-mark";
import { Field, fmtDate } from "@/components/ui";
import { acknowledgeAction } from "../actions";

export const metadata: Metadata = { title: "Read and confirm", robots: { index: false, follow: false } };

const WHY = { expired: "This link has expired.", withdrawn: "This link is no longer active.", invalid: "This link is not valid." } as const;

// Public, no sign-in. The link is the key (unguessable, stored hashed, expires). It shows one policy or handbook and what this
// person has confirmed: nothing else about them or their colleagues.
export default async function ReadAndConfirm({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const found = await lookupAck(db, token);
  if (found.ok && (await consultancyPaused(found.consultancy.id))) return <PausedCard />;
  if (!found.ok) {
    return (
      <main className="mx-auto my-12 max-w-xl p-4">
        <div className="glass p-8 text-center"><h1 className="h-display">{WHY[found.reason]}</h1><p className="dim mt-3">Please ask your HR contact for a new link.</p></div>
      </main>
    );
  }
  const accent = safeBrandColor(found.consultancy.brandColor);
  return (
    <main className="mx-auto my-8 max-w-xl p-4">
      <div className="glass p-6 sm:p-8" style={{ borderTop: accent ? `4px solid ${accent}` : undefined }}>
        <div className="mb-3 flex items-center gap-3"><BrandMark src={logoSrc(found.consultancy)} name={found.consultancy.name} size={36} /></div>
        <p className="eyebrow">{found.consultancy.name} for {found.clientName}</p>
        <h1 className="h-display mt-1">Hello {found.firstName}</h1>
        <p className="dim mt-2">Please read <strong>{found.title}</strong>, which takes effect on {fmtDate(found.effectiveFrom)}, and then confirm below.</p>

        <p className="mt-5"><a className="btn btn-primary" href={`/ack/${token}/file`} target="_blank" rel="noreferrer">Read the {found.kind === "handbook" ? "handbook" : "policy"} (PDF)</a></p>

        {found.acknowledgedAt ? (
          <div className="glass-flat mt-6 p-4 text-sm">
            <strong>Confirmed.</strong> You confirmed on {fmtDate(found.acknowledgedAt)}{found.ackName ? ` as ${found.ackName}` : ""}. You do not need to do anything more.
          </div>
        ) : (
          <div className="mt-6">
            <h2 className="h-section mb-2">Confirm that you have read it</h2>
            <ActionForm action={acknowledgeAction.bind(null, token)} submit="I confirm">
              <Field label="Your full name"><input className="input" name="name" required maxLength={80} autoComplete="name" /></Field>
              <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="confirm" className="mt-1" required /> <span>I have read and understood this {found.kind === "handbook" ? "handbook" : "policy"} and I agree to follow it.</span></label>
              <p className="faint text-xs">The link works until {fmtDate(found.expiresAt)}. Your name and the time are recorded for your employer.</p>
            </ActionForm>
          </div>
        )}
      </div>
    </main>
  );
}
