import type { Metadata } from "next";
import { PausedCard } from "@/components/paused-card";
import { consultancyPaused } from "@/lib/owner/paused";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { verifyToken } from "@/lib/auth/tokens";
import { isFeatureOn } from "@/lib/features/server";
import { logoSrc, safeBrandColor } from "@/lib/account/logo";
import { componentsOf, fmtDay } from "@/lib/services/offer";
import { JOINING_LABEL, STATUS_LABEL } from "@/lib/offer/rules";
import { istToday } from "@/lib/time";
import { BrandMark } from "@/components/brand-mark";
import { ErrorLine, Notice } from "@/components/ui";
import { answerOffer } from "./actions";

export const metadata: Metadata = { title: "Your offer", robots: { index: false, follow: false }, referrer: "no-referrer" };

const inr = (n: number): string => `₹${n.toLocaleString("en-IN")}`;

// The candidate's own offer, opened from the link they were sent. It shows only this offer: the numbers, the letter, and the
// three things they can do. Nothing about other candidates or the client's internal notes.
export default async function OfferPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ done?: string; error?: string }> }) {
  const [{ token }, sp] = await Promise.all([params, searchParams]);
  const id = verifyToken("offer", token);
  if (!id) notFound();
  const o = await db.offer.findUnique({ where: { id }, include: { profile: { select: { name: true, requisition: { select: { title: true, clientId: true, client: { select: { name: true } }, consultancy: { select: { id: true, name: true, plan: true, logoKey: true, logoUpdatedAt: true, brandColor: true } } } } } } } });
  // An offer that was never sent (or is still being approved) must not be readable by its link.
  if (!o || ["DRAFT", "PENDING_APPROVAL", "CHANGES_REQUESTED", "APPROVED"].includes(o.status)) notFound();
  const c = o.profile.requisition.consultancy;
  if (!(await isFeatureOn("requisition_tracker", c.id, c.plan, o.profile.requisition.clientId))) notFound();
  if (await consultancyPaused(c.id)) return <PausedCard />;
  const accent = safeBrandColor(c.brandColor);
  const open = o.status === "SENT" && o.validUntil >= istToday(new Date());
  const parts = componentsOf(o);

  return (
    <main className="mx-auto my-8 max-w-xl p-4">
      <header className="glass mb-5 p-5" style={{ borderTop: accent ? `4px solid ${accent}` : undefined }}>
        <div className="mb-2"><BrandMark src={logoSrc(c)} name={c.name} size={34} /></div>
        <p className="eyebrow">{c.name}</p>
        <h1 className="h-display mt-1">Offer: {o.designation}</h1>
        <p className="faint mt-1 text-sm">For {o.profile.name} · {o.profile.requisition.client.name}</p>
      </header>

      {sp.error && <div className="mb-4"><ErrorLine>{sp.error}</ErrorLine></div>}
      {sp.done === "accept" && <div className="mb-4"><Notice tone="green">Thank you. You have accepted the offer, and {c.name} has been told.</Notice></div>}
      {sp.done === "decline" && <div className="mb-4"><Notice>You have declined the offer. {c.name} has been told.</Notice></div>}
      {sp.done === "counter" && <div className="mb-4"><Notice tone="blue">Your note has been sent to {c.name}. The offer is still open.</Notice></div>}
      {o.status === "ACCEPTED" && !sp.done && <div className="mb-4"><Notice tone="green">You accepted this offer on {fmtDay(o.respondedAt ?? o.sentAt ?? new Date())}. Joining: {JOINING_LABEL[o.joining].toLowerCase()}.</Notice></div>}
      {!open && o.status === "SENT" && <div className="mb-4"><Notice tone="red">The last day to answer ({fmtDay(o.validUntil)}) has passed. Please contact {c.name}.</Notice></div>}
      {(o.status === "LAPSED" || o.status === "WITHDRAWN" || o.status === "DECLINED") && !sp.done && <div className="mb-4"><Notice>This offer is {STATUS_LABEL[o.status].toLowerCase()}.</Notice></div>}

      <section className="glass grid gap-3 p-5 text-sm">
        <dl className="grid gap-2">
          <div className="flex justify-between gap-4"><dt className="faint">Annual CTC</dt><dd className="font-semibold">{inr(o.ctc)}</dd></div>
          <div className="flex justify-between gap-4"><dt className="faint">Joining date</dt><dd>{fmtDay(o.joiningDate)}</dd></div>
          {o.location && <div className="flex justify-between gap-4"><dt className="faint">Location</dt><dd>{o.location}</dd></div>}
          {o.department && <div className="flex justify-between gap-4"><dt className="faint">Department</dt><dd>{o.department}</dd></div>}
          {o.reportingTo && <div className="flex justify-between gap-4"><dt className="faint">Reports to</dt><dd>{o.reportingTo}</dd></div>}
          <div className="flex justify-between gap-4"><dt className="faint">Open until</dt><dd>{fmtDay(o.validUntil)}</dd></div>
        </dl>
        {parts.length > 0 && (
          <div className="border-t pt-3" style={{ borderColor: "var(--line)" }}>
            <div className="faint mb-1 text-xs">How the CTC is made up (a year)</div>
            <ul>{parts.map((p) => <li key={p.name} className="flex justify-between gap-4"><span>{p.name}</span><span>{inr(p.annual)}</span></li>)}</ul>
          </div>
        )}
        {o.docId && (o.status === "SENT" || o.status === "ACCEPTED") && <div><a className="btn btn-sm" href={`/api/offers/${encodeURIComponent(token)}/letter`}>Read your offer letter (PDF)</a></div>}
      </section>

      {open && (
        <form action={answerOffer.bind(null, token)} className="glass mt-5 grid gap-3 p-5">
          <h2 className="h-section">Your answer</h2>
          <label className="field"><span>A note (needed to decline or to ask for a change, optional to accept)</span><textarea className="input" name="note" rows={3} maxLength={500} /></label>
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-primary" name="action" value="accept" type="submit">Accept the offer</button>
            <button className="btn" name="action" value="counter" type="submit">I would like to discuss something</button>
            <button className="btn btn-danger" name="action" value="decline" type="submit">Decline</button>
          </div>
          <p className="faint text-xs">Accepting tells {c.name} you agree to the terms in the letter. Please read the letter first.</p>
        </form>
      )}
    </main>
  );
}
