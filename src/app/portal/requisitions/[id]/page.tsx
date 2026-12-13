import type { Metadata } from "next";
import { RememberForm } from "@/components/remember-form";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireClientUser } from "@/lib/auth/context";
import { isFeatureOn } from "@/lib/features/server";
import { loadSheets } from "@/lib/services/share-pack";
import { REJECTION_REASONS, daysWaiting, reasonLabel } from "@/lib/requisition/review";
import { STAGES, STAGE_LABEL, type Stage } from "@/lib/requisition/stages";
import { SheetView } from "@/components/sheet-view";
import { StageBadge } from "@/components/stage";
import { Badge, Card, Empty, ErrorLine, Notice, PageHeader, fmtDate } from "@/components/ui";
import { InterviewDetailsFields, SlotFields } from "@/components/interview-fields";
import { MODE_LABEL, RECOMMENDATIONS, STATUS_LABEL as IV_STATUS, fmtIst, type Mode } from "@/lib/interview/rules";
import { componentsOf, fmtDay } from "@/lib/services/offer";
import { STATUS_LABEL as OFFER_STATUS } from "@/lib/offer/rules";
import { addClientComment, bulkReview, decideOffer, interviewFeedbackAsClient, offerTimesAsClient, reviewProfile } from "../../actions";

export const metadata: Metadata = { title: "Candidates" };

const fact = (facts: Array<{ label: string; value: string }>, label: string): string => facts.find((f) => f.label === label)?.value ?? "-";

export default async function PortalRequisition({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ stage?: string; profile?: string; error?: string; notice?: string; done?: string }> }) {
  const ctx = await requireClientUser();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!(await isFeatureOn("client_portal", ctx.consultancyId, ctx.plan, ctx.clientId))) notFound();
  const req = await db.requisition.findFirst({ where: { id, clientId: ctx.clientId, consultancyId: ctx.consultancyId }, select: { id: true, title: true, clientId: true, consultancyId: true } });
  if (!req) notFound();
  // The same masked sheets as the shared link: no phone, email or original resume, and blind mode if it is on for this client.
  const [rows, watermark] = await Promise.all([loadSheets(req, ctx.plan), isFeatureOn("sheet_watermark", ctx.consultancyId, ctx.plan, ctx.clientId)]);

  const now = new Date();
  const filter = (STAGES as readonly string[]).includes(sp.stage ?? "") ? (sp.stage as Stage) : null;
  const shown = filter ? rows.filter((r) => r.stage === filter) : rows;
  const focus = sp.profile ? rows.find((r) => r.profileId === sp.profile) ?? null : null;
  // Internal notes never leave the consultancy: they are filtered out in the query, not on the page.
  const ivs = focus ? await db.interview.findMany({ where: { profileId: focus.profileId }, orderBy: { round: "asc" }, include: { feedbacks: { select: { id: true, rating: true, authorName: true, recommendation: true }, orderBy: { createdAt: "asc" } } } }) : [];
  const offers = focus ? await db.offer.findMany({ where: { profileId: focus.profileId, status: { notIn: ["DRAFT", "WITHDRAWN"] } }, orderBy: { createdAt: "desc" }, take: 5 }) : [];
  const thread = focus ? await db.profileComment.findMany({ where: { profileId: focus.profileId, internal: false }, orderBy: { createdAt: "asc" }, take: 100 }) : [];
  const q = (extra: Record<string, string | null>) => {
    const p = new URLSearchParams();
    const merged = { stage: filter, ...extra };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    const s = p.toString();
    return `/portal/requisitions/${id}${s ? `?${s}` : ""}`;
  };
  const reasonSelect = (
    <select className="input !w-auto" name="reason" defaultValue="" aria-label="Reason for rejecting">
      <option value="">If rejecting: reason</option>
      {REJECTION_REASONS.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
    </select>
  );

  return (
    <>
      <Link href="/portal" className="faint mb-2 inline-block text-sm hover:underline">← All roles</Link>
      <PageHeader eyebrow="Candidates" title={req.title}>{rows.length > 0 && <a href={`/portal/requisitions/${id}/pdf`} className="btn" download>Download profiles (PDF)</a>}</PageHeader>
      {sp.error && <ErrorLine>{sp.error}</ErrorLine>}
      {(sp.notice || sp.done) && <div className="mb-4"><Notice tone="green">{sp.notice ?? "Thank you. Your consultant has been told."}</Notice></div>}

      {rows.length === 0 ? <Empty title="No candidates yet" hint="Your consultant will add profiles here as they find them." /> : (
        <>
          <div className="mb-4 flex flex-wrap gap-2" aria-label="Filter by stage">
            <Link href={q({ stage: null })} className="chip" aria-current={!filter ? "true" : undefined}>All <span className="faint">{rows.length}</span></Link>
            {STAGES.map((s) => { const n = rows.filter((r) => r.stage === s).length; return n ? <Link key={s} href={q({ stage: s })} className="chip" aria-current={filter === s ? "true" : undefined}>{s === "SUBMITTED" ? "To review" : STAGE_LABEL[s]} <span className="faint">{n}</span></Link> : null; })}
          </div>

          <div className={`grid gap-5 ${focus ? "xl:grid-cols-[1.4fr_1fr]" : ""}`}>
            <RememberForm id={`bulk-${id}`} action={bulkReview.bind(null, id)}>
              <Card className="overflow-x-auto !p-2">
                <table className="table">
                  <thead><tr><th><span className="sr-only">Select</span></th><th>Candidate</th><th>Experience</th><th>Expects</th><th>Notice</th><th>Stage</th><th>Waiting</th></tr></thead>
                  <tbody>
                    {shown.map((r) => (
                      <tr key={r.profileId} aria-selected={focus?.profileId === r.profileId}>
                        <td>{(r.stage === "SUBMITTED" || r.stage === "SHORTLISTED") && <input type="checkbox" name="id" value={r.profileId} aria-label={`Select ${r.sheet.name}`} />}</td>
                        <td><Link href={q({ profile: r.profileId })} className="font-semibold hover:underline">{r.sheet.name}</Link></td>
                        <td className="text-sm">{fact(r.sheet.facts, "Experience")}</td>
                        <td className="text-sm">{fact(r.sheet.facts, "Expected CTC").replace(" a year", "")}</td>
                        <td className="text-sm">{fact(r.sheet.facts, "Notice period")}</td>
                        <td><StageBadge stage={r.stage} /></td>
                        <td className="text-sm">{r.stage === "SUBMITTED" ? <Badge tone={daysWaiting(r.submittedAt, now) >= 7 ? "red" : "blue"}>{daysWaiting(r.submittedAt, now)}d</Badge> : <span className="faint">-</span>}</td>
                      </tr>
                    ))}
                    {shown.length === 0 && <tr><td colSpan={7} className="faint py-6 text-center">No candidates at this stage.</td></tr>}
                  </tbody>
                </table>
              </Card>
              <div className="glass-flat mt-3 flex flex-wrap items-center gap-2 p-3">
                <span className="faint text-sm">With the ticked:</span>
                <input className="input !w-56" name="comment" placeholder="Comment (optional)" maxLength={500} aria-label="Comment" />
                {reasonSelect}
                <button className="btn btn-sm btn-primary" name="to" value="SHORTLISTED" type="submit">Shortlist</button>
                <button className="btn btn-sm btn-danger" name="to" value="REJECTED" type="submit">Reject</button>
              </div>
            </RememberForm>

            {focus && (
              <aside className="grid content-start gap-4" aria-label={`Details for ${focus.sheet.name}`}>
                <div className="flex items-center justify-between"><h2 className="h-section">Candidate</h2><Link href={q({ profile: null })} className="faint text-sm hover:underline">Close</Link></div>
                <SheetView sheet={focus.sheet} watermark={watermark ? ctx.consultancyName : null} stage={<StageBadge stage={focus.stage} />} />
                <a href={`/portal/requisitions/${id}/pdf?c=${encodeURIComponent(focus.profileId)}`} className="btn" download>Download this profile (PDF)</a>
                {focus.stage === "REJECTED" && <p className="dim text-sm">Rejected{reasonLabel(focus.rejectionReason) ? `: ${reasonLabel(focus.rejectionReason)}` : ""}.</p>}
                {focus.clientComment && <p className="faint text-sm">Your note: {focus.clientComment}</p>}
                {(focus.stage === "SUBMITTED" || focus.stage === "SHORTLISTED") && (
                  <RememberForm id={`review-${focus.profileId}`} action={reviewProfile.bind(null, id, focus.profileId)} className="glass-flat grid gap-2 p-3">
                    <input className="input" name="comment" placeholder="Comment (optional)" aria-label="Comment" maxLength={500} />
                    {reasonSelect}
                    <div className="flex flex-wrap gap-2">
                      {focus.stage === "SUBMITTED" && <button className="btn btn-sm btn-primary" name="to" value="SHORTLISTED" type="submit">Shortlist</button>}
                      <button className="btn btn-sm" name="to" value="INTERVIEW_SCHEDULED" type="submit">Request interview</button>
                      <button className="btn btn-sm btn-danger" name="to" value="REJECTED" type="submit">Reject</button>
                    </div>
                  </RememberForm>
                )}
                {offers.length > 0 && (
                  <div>
                    <h3 className="h-section mb-2">Offer</h3>
                    <ul className="grid gap-2">
                      {offers.map((o) => (
                        <li key={o.id} className="glass-flat p-3 text-sm">
                          <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium">{o.designation}: ₹{o.ctc.toLocaleString("en-IN")} a year</span><Badge tone={o.status === "PENDING_APPROVAL" ? "blue" : o.status === "ACCEPTED" ? "green" : "dim"}>{o.status === "PENDING_APPROVAL" ? "Waiting for you" : OFFER_STATUS[o.status]}</Badge></div>
                          <p className="faint text-xs">Joining {fmtDay(o.joiningDate)} · open until {fmtDay(o.validUntil)}{o.location ? ` · ${o.location}` : ""}</p>
                          <p className="faint text-xs">{componentsOf(o).map((c) => `${c.name} ₹${c.annual.toLocaleString("en-IN")}`).join(" · ")}</p>
                          {o.approvalNote && <p className="dim mt-1 text-xs">Your note: {o.approvalNote}</p>}
                          {o.status === "PENDING_APPROVAL" && (
                            <form action={decideOffer.bind(null, id, focus.profileId, o.id)} className="mt-2 grid gap-2">
                              <input className="input" name="note" maxLength={500} placeholder="A note (needed if you ask for changes)" aria-label="Note" />
                              <div className="flex flex-wrap gap-2"><button className="btn btn-sm btn-primary" name="decision" value="approve" type="submit">Approve this offer</button><button className="btn btn-sm" name="decision" value="changes" type="submit">Ask for changes</button></div>
                              <p className="faint text-xs">Nothing reaches the candidate until you approve.</p>
                            </form>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {(ivs.length > 0 || ["SUBMITTED", "SHORTLISTED", "INTERVIEW_SCHEDULED"].includes(focus.stage)) && (
                  <div>
                    <h3 className="h-section mb-2">Interviews</h3>
                    {ivs.length === 0 ? <p className="faint text-sm">None arranged yet.</p> : (
                      <ul className="grid gap-2">
                        {ivs.map((v) => {
                          const held = v.status === "SCHEDULED" && v.scheduledAt !== null && v.scheduledAt <= now;
                          return (
                            <li key={v.id} className="glass-flat p-3 text-sm">
                              <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium">Round {v.round}{v.roundName ? `: ${v.roundName}` : ""}</span><Badge tone={v.status === "SCHEDULED" || v.status === "COMPLETED" ? "green" : "dim"}>{IV_STATUS[v.status]}</Badge></div>
                              <p className="faint text-xs">{v.scheduledAt ? fmtIst(v.scheduledAt) : "Time not chosen yet"}{v.mode ? ` · ${MODE_LABEL[v.mode as Mode]}` : ""}</p>
                              {v.feedbacks.map((f) => <p key={f.id} className="mt-1 text-xs">{f.authorName}: {f.rating}/5, {RECOMMENDATIONS.find((r) => r.key === f.recommendation)?.label}</p>)}
                              {(held || v.status === "COMPLETED") && (
                                <details className="mt-2">
                                  <summary className="cursor-pointer text-xs font-medium">Give feedback</summary>
                                  <form action={interviewFeedbackAsClient.bind(null, id, focus.profileId, v.id)} className="mt-2 grid gap-2">
                                    <label className="field"><span>Rating (1 to 5)</span><input className="input" name="rating" type="number" min={1} max={5} required /></label>
                                    <label className="field"><span>Your recommendation</span><select className="input" name="recommendation" defaultValue="" required><option value="" disabled>Choose</option>{RECOMMENDATIONS.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}</select></label>
                                    <label className="field"><span>Strengths</span><input className="input" name="strengths" maxLength={1000} /></label>
                                    <label className="field"><span>Concerns</span><input className="input" name="concerns" maxLength={1000} /></label>
                                    <label className="field"><span>If not proceeding: reason</span><select className="input" name="reason" defaultValue=""><option value="">-</option>{REJECTION_REASONS.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}</select></label>
                                    <div><button className="btn btn-sm btn-primary" type="submit">Send feedback</button></div>
                                  </form>
                                </details>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                    {["SUBMITTED", "SHORTLISTED", "INTERVIEW_SCHEDULED"].includes(focus.stage) && !ivs.some((v) => v.status === "AWAITING_SLOT") && (
                      <details className="mt-3">
                        <summary className="cursor-pointer text-sm font-medium">Offer interview times</summary>
                        <form action={offerTimesAsClient.bind(null, id, focus.profileId)} className="mt-2 grid gap-3">
                          <SlotFields />
                          <InterviewDetailsFields />
                          <div><button className="btn btn-sm btn-primary" type="submit">Send these times to my consultant</button></div>
                        </form>
                      </details>
                    )}
                  </div>
                )}
                <div>
                  <h3 className="h-section mb-2">Conversation</h3>
                  {thread.length === 0 ? <p className="faint text-sm">No comments yet.</p> : (
                    <ul className="grid gap-2">
                      {thread.map((c) => (
                        <li key={c.id} className="glass-flat p-3 text-sm">
                          <p className="whitespace-pre-line">{c.body}</p>
                          <p className="faint mt-1 text-xs">{c.side === "CLIENT" ? "You" : ctx.consultancyName}{c.side === "CLIENT" ? ` (${c.authorName})` : `, ${c.authorName}`} · {fmtDate(c.createdAt)}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                  <form action={addClientComment.bind(null, id, focus.profileId)} className="mt-3 grid gap-2">
                    <textarea className="input" name="body" rows={2} maxLength={1000} placeholder="Write to your consultant about this candidate" aria-label="Comment" required />
                    <div><button className="btn btn-sm" type="submit">Send comment</button></div>
                  </form>
                </div>
              </aside>
            )}
          </div>
        </>
      )}
    </>
  );
}
