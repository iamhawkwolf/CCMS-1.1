import type { Metadata } from "next";
import { PausedCard } from "@/components/paused-card";
import { consultancyPaused } from "@/lib/owner/paused";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { verifyToken } from "@/lib/auth/tokens";
import { isFeatureOn } from "@/lib/features/server";
import { logoSrc, safeBrandColor } from "@/lib/account/logo";
import { MODE_LABEL, fmtIst, type Mode } from "@/lib/interview/rules";
import { BrandMark } from "@/components/brand-mark";
import { ErrorLine, Notice } from "@/components/ui";
import { bookInterview } from "./actions";

export const metadata: Metadata = { title: "Your interview", robots: { index: false, follow: false }, referrer: "no-referrer" };

// For the candidate and the panel, opened from the link they were sent. It shows the time and how to join, lets the candidate pick
// from the times offered, and gives a calendar file. It shows no one's contact details and no other candidate.
export default async function InterviewPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ booked?: string; error?: string }> }) {
  const [{ token }, sp] = await Promise.all([params, searchParams]);
  const id = verifyToken("booking", token);
  if (!id) notFound();
  const i = await db.interview.findUnique({
    where: { id },
    include: { slots: { orderBy: { startsAt: "asc" } }, profile: { select: { requisition: { select: { title: true, clientId: true, consultancyId: true, client: { select: { name: true } }, consultancy: { select: { id: true, name: true, plan: true, logoKey: true, logoUpdatedAt: true, brandColor: true } } } } } } },
  });
  if (!i) notFound();
  const req = i.profile.requisition;
  const c = req.consultancy;
  if (!(await isFeatureOn("requisition_tracker", c.id, c.plan, req.clientId))) notFound();
  if (await consultancyPaused(c.id)) return <PausedCard />;
  const blind = await isFeatureOn("blind_mode", c.id, c.plan, req.clientId);
  const accent = safeBrandColor(c.brandColor);
  const open = i.slots.filter((s) => !s.takenAt && s.startsAt.getTime() > Date.now());

  return (
    <main className="mx-auto my-8 max-w-xl p-4">
      <header className="glass mb-5 p-5" style={{ borderTop: accent ? `4px solid ${accent}` : undefined }}>
        <div className="mb-2"><BrandMark src={logoSrc(c)} name={c.name} size={34} /></div>
        <p className="eyebrow">{c.name}{blind ? "" : ` · ${req.client.name}`}</p>
        <h1 className="h-display mt-1">Interview: {req.title}</h1>
        <p className="faint mt-1 text-sm">Round {i.round}{i.roundName ? `, ${i.roundName}` : ""}</p>
      </header>

      {sp.error && <div className="mb-4"><ErrorLine>{sp.error}</ErrorLine></div>}
      {sp.booked && <div className="mb-4"><Notice tone="green">Your time is confirmed. We have told everyone.</Notice></div>}

      {i.status === "CANCELLED" && <Notice tone="red">This interview has been cancelled{i.cancelReason ? `: ${i.cancelReason}` : ""}. {c.name} will be in touch if it is set up again.</Notice>}

      {i.status === "AWAITING_SLOT" && (
        open.length === 0 ? <Notice>No times are open any more. Please contact {c.name} for new ones.</Notice> : (
          <form action={bookInterview.bind(null, token)} className="glass grid gap-3 p-5">
            <h2 className="h-section">Pick a time</h2>
            <p className="dim text-sm">{i.durationMins} minutes · {i.mode ? MODE_LABEL[i.mode as Mode] : ""}. Times are India time.</p>
            <fieldset className="grid gap-2">
              {open.map((s, k) => <label key={s.id} className="flex items-center gap-2 text-sm"><input type="radio" name="slot" value={s.id} required defaultChecked={k === 0} /> {fmtIst(s.startsAt)}</label>)}
            </fieldset>
            <div><button className="btn btn-primary" type="submit">Confirm this time</button></div>
          </form>
        )
      )}

      {(i.status === "SCHEDULED" || i.status === "COMPLETED") && i.scheduledAt && (
        <section className="glass grid gap-2 p-5 text-sm">
          <div className="h-section">{fmtIst(i.scheduledAt)}</div>
          <div className="dim">{i.durationMins} minutes · {i.mode ? MODE_LABEL[i.mode as Mode] : ""}. India time.</div>
          {i.mode === "VIDEO" && i.meetingLink && i.status === "SCHEDULED" && <div>Join: <a className="link break-all" href={i.meetingLink} target="_blank" rel="noopener noreferrer">{i.meetingLink}</a></div>}
          {i.mode === "ONSITE" && i.location && <div>Where: {i.location}</div>}
          {i.status === "SCHEDULED" && <div className="mt-2"><a className="btn btn-sm" href={`/api/interviews/${encodeURIComponent(token)}/ics`}>Add to my calendar</a></div>}
          {i.status === "COMPLETED" && <div className="faint">This interview has taken place.</div>}
        </section>
      )}

      {(i.status === "NO_SHOW_CANDIDATE" || i.status === "NO_SHOW_PANEL") && <Notice>This interview did not take place. Please contact {c.name}.</Notice>}
      <p className="faint mt-6 text-center text-xs">Need to change the time? Please contact {c.name}; do not reply to this page.</p>
    </main>
  );
}
