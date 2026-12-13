import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { CONSENT_LABEL, CONSENT_METHODS } from "@/lib/candidate/fields";
import { loadHistory } from "@/lib/services/candidate";
import { STAGE_LABEL, type Stage } from "@/lib/requisition/stages";
import { StageBadge } from "@/components/stage";
import { Badge, Card, ErrorLine, Field, Notice, PageHeader, fmtDate } from "@/components/ui";
import { addNote, deleteCandidateFiles, recordConsent, setDoNotSubmit, setTags, updateCandidate } from "../actions";
import { CandidateFields } from "../fields";

export const metadata: Metadata = { title: "Candidate" };

export default async function CandidatePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const ctx = await requireStaff();
  const [{ id }, { error, notice }] = await Promise.all([params, searchParams]);
  const c = await db.candidate.findFirst({ where: { id, consultancyId: ctx.consultancyId }, include: { notes: { orderBy: { createdAt: "desc" }, take: 100 } } });
  if (!c) notFound();
  const manage = can(ctx.role, "candidates.manage");
  const today = new Date().toISOString().slice(0, 10);

  const [history, people] = await Promise.all([
    loadHistory(ctx, id),
    db.user.findMany({ where: { id: { in: [...new Set([...c.notes.map((n) => n.authorId), c.consentById, c.doNotSubmitById, c.createdById].filter((x): x is string => !!x))] }, consultancyId: ctx.consultancyId }, select: { id: true, name: true } }),
  ]);
  const who = (uid: string | null) => people.find((p) => p.id === uid)?.name ?? null;
  const exp = c.experienceYears === null ? null : Number(c.experienceYears);

  return (
    <>
      <PageHeader eyebrow={[c.currentCompany, c.location].filter(Boolean).join(" · ") || "Candidate"} title={c.name} back="/app/candidates">
        {c.doNotSubmit && <Badge tone="red">Do not submit</Badge>}
        {c.consentAt ? <Badge tone="green">Consent recorded</Badge> : <Badge tone="dim">No consent record</Badge>}
        <Badge tone="blue">{history.rows.length + history.hidden} submission{history.rows.length + history.hidden === 1 ? "" : "s"}</Badge>
      </PageHeader>
      {error && <ErrorLine>{error}</ErrorLine>}
      {notice && <div className="mb-4"><Notice tone="blue">{notice}</Notice></div>}
      {c.doNotSubmit && <div className="mb-4"><Notice tone="red">Do not submit{c.doNotSubmitReason ? `: ${c.doNotSubmitReason}` : "."} {c.doNotSubmitAt ? `Marked ${fmtDate(c.doNotSubmitAt)}${who(c.doNotSubmitById) ? ` by ${who(c.doNotSubmitById)}` : ""}.` : ""}</Notice></div>}

      <div className="grid gap-5 xl:grid-cols-[2fr_1fr]">
        <div className="grid content-start gap-5">
          <Card>
            <h2 className="h-section mb-1">History</h2>
            <p className="dim mb-4 text-sm">Every requisition this person was submitted to, with the outcome so far.</p>
            {c.resumeKey && <p className="mb-4 text-sm">Resume on file: <a className="link" href={`/api/candidate-resume/${c.id}`}>{c.resumeName ?? "Download the original resume"}</a></p>}
            {history.rows.length === 0 ? (history.hidden === 0 ? <p className="faint text-sm">Not submitted to anyone yet.</p> : null) : (
              <ul className="grid gap-3">
                {history.rows.map((h) => (
                  <li key={h.profileId} className="glass-flat p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <Link href={`/app/requisitions/${h.requisitionId}`} className="font-semibold hover:underline">{h.requisitionTitle}</Link>
                        <div className="faint text-xs">{h.clientName}</div>
                      </div>
                      <StageBadge stage={h.stage as Stage} />
                    </div>
                    <p className="faint mt-1 text-xs">Submitted {fmtDate(h.submittedAt)}{h.submittedBy ? ` by ${h.submittedBy}` : ""} · last change {fmtDate(h.lastChange)} ({STAGE_LABEL[h.stage as Stage]})</p>
                    {h.clientComment && <p className="dim mt-2 text-sm">Client: {h.clientComment}</p>}
                    {h.hasResume && <p className="mt-1 text-xs"><a className="link" href={`/api/resume/${h.profileId}`}>Download original resume</a></p>}
                  </li>
                ))}
              </ul>
            )}
            {history.hidden > 0 && <p className="faint mt-3 text-xs">{history.hidden} more submission{history.hidden === 1 ? " is" : "s are"} at clients you are not assigned to.</p>}
          </Card>

          <Card>
            <h2 className="h-section mb-3">Notes</h2>
            {manage && (
              <form action={addNote.bind(null, id)} className="mb-4 grid gap-2">
                <textarea className="input" name="body" rows={3} maxLength={2000} placeholder="What did you learn from the call? Anything the next person should know." aria-label="Note" required />
                <div><button className="btn btn-sm" type="submit">Add note</button></div>
              </form>
            )}
            {c.notes.length === 0 ? <p className="faint text-sm">No notes yet.</p> : (
              <ul className="grid gap-0">
                {c.notes.map((n) => (
                  <li key={n.id} className="border-t py-3 first:border-t-0 first:pt-0" style={{ borderColor: "var(--line)" }}>
                    <p className="whitespace-pre-line text-sm">{n.body}</p>
                    <p className="faint text-xs">{who(n.authorId) ?? "Someone who has since left"} · {n.createdAt.toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" })}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="grid content-start gap-5">
          <Card>
            <h2 className="h-section mb-3">Details</h2>
            <dl className="grid gap-2 text-sm">
              {([
                ["Phone", c.phone], ["Email", c.email], ["Company", c.currentCompany], ["Location", c.location],
                ["Experience", exp === null ? null : `${exp} years`],
                ["Current CTC", c.currentCtc === null ? null : `₹${c.currentCtc.toLocaleString("en-IN")}`],
                ["Expected CTC", c.expectedCtc === null ? null : `₹${c.expectedCtc.toLocaleString("en-IN")}`],
                ["Notice", c.noticeDays === null ? null : `${c.noticeDays} days`],
                ["Added", `${fmtDate(c.createdAt)}${who(c.createdById) ? ` by ${who(c.createdById)}` : ""} (${c.source === "IMPORT" ? "imported" : c.source === "MANUAL" ? (c.resumeName || c.resumeKey ? "added from a résumé upload" : "added by hand") : c.source === "JOB_LINK" ? "applied through a job link" : "from a submission"})`],
              ] as Array<[string, string | null]>).map(([k, val]) => val && <div key={k} className="flex justify-between gap-4"><dt className="faint">{k}</dt><dd className="text-right">{val}</dd></div>)}
            </dl>
            {c.skills.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5">{c.skills.map((k) => <Badge key={k}>{k}</Badge>)}</div>}
            {c.education.length > 0 && <div className="mt-3"><div className="faint text-xs">Education</div><ul className="text-sm">{c.education.map((e) => <li key={e}>{e}</li>)}</ul></div>}
            {c.employers.length > 0 && <div className="mt-3"><div className="faint text-xs">Previous employers</div><p className="text-sm">{c.employers.join(", ")}</p></div>}
            {c.currentTitle && <div className="mt-3"><div className="faint text-xs">Current role</div><p className="text-sm">{c.currentTitle}</p></div>}
            {c.summary && <div className="mt-3"><div className="faint text-xs">Summary</div><p className="text-sm">{c.summary}</p></div>}
            {c.workHistory.length > 0 && <div className="mt-3"><div className="faint text-xs">Work history</div><ul className="list-disc pl-5 text-sm">{c.workHistory.map((w) => <li key={w}>{w}</li>)}</ul></div>}
            {c.certifications.length > 0 && <div className="mt-3"><div className="faint text-xs">Certifications</div><ul className="list-disc pl-5 text-sm">{c.certifications.map((w) => <li key={w}>{w}</li>)}</ul></div>}
            {c.languages.length > 0 && <div className="mt-3"><div className="faint text-xs">Languages</div><p className="text-sm">{c.languages.join(", ")}</p></div>}
            {manage && (
              <details className="mt-4 border-t pt-3" style={{ borderColor: "var(--line)" }}>
                <summary className="cursor-pointer text-sm font-medium">Edit details</summary>
                <form action={updateCandidate.bind(null, id)} className="mt-3 grid gap-3">
                  <CandidateFields d={{ ...c, experienceYears: exp }} withTags />
                  <div><button className="btn btn-primary btn-sm" type="submit">Save changes</button></div>
                </form>
              </details>
            )}
          </Card>

          <Card>
            <h2 className="h-section mb-3">Tags</h2>
            {c.tags.length > 0 ? <div className="mb-3 flex flex-wrap gap-1.5">{c.tags.map((t) => <Link key={t} href={`/app/candidates?tag=${encodeURIComponent(t)}`}><Badge>{t}</Badge></Link>)}</div> : <p className="faint mb-3 text-sm">No tags.</p>}
            {manage && (
              <form action={setTags.bind(null, id)} className="flex flex-wrap items-end gap-2">
                <Field label="Tags" hint="Separate with commas."><input className="input !w-56" name="tags" defaultValue={c.tags.join(", ")} /></Field>
                <button className="btn btn-sm" type="submit">Save tags</button>
              </form>
            )}
          </Card>

          <Card>
            <h2 className="h-section mb-3">Consent</h2>
            {c.consentAt && c.consentMethod ? (
              <p className="text-sm">Agreed to us holding their details: <strong>{CONSENT_LABEL[c.consentMethod].toLowerCase()}</strong>, on {fmtDate(c.consentAt)}{who(c.consentById) ? `, recorded by ${who(c.consentById)}` : ""}.{c.consentNote ? <span className="dim"> &ldquo;{c.consentNote}&rdquo;</span> : null}</p>
            ) : <p className="dim text-sm">Not recorded yet. Record how and when this person agreed.</p>}
            {manage && (
              <details className="mt-3">
                <summary className="cursor-pointer text-sm font-medium">{c.consentAt ? "Update the record" : "Record consent"}</summary>
                <form action={recordConsent.bind(null, id)} className="mt-3 grid gap-3">
                  <Field label="How was it given?"><select className="input" name="method" defaultValue={c.consentMethod ?? "EMAIL"}>{CONSENT_METHODS.map((m) => <option key={m} value={m}>{CONSENT_LABEL[m]}</option>)}</select></Field>
                  <Field label="Date"><input className="input" name="date" type="date" max={today} required defaultValue={c.consentAt ? c.consentAt.toISOString().slice(0, 10) : today} /></Field>
                  <Field label="Note (optional)"><input className="input" name="note" maxLength={300} defaultValue={c.consentNote ?? ""} placeholder="Replied YES to our message" /></Field>
                  <div><button className="btn btn-sm" type="submit">Save</button></div>
                </form>
              </details>
            )}
          </Card>

          {ctx.role === "ADMIN" && (
            <Card>
              <h2 className="h-section mb-1">Resume files</h2>
              <p className="dim mb-3 text-sm">{c.filesDeletedAt ? `The original resume files were deleted on ${fmtDate(c.filesDeletedAt)}. The details above remain.` : "For when the candidate asks us to delete their documents. Removes the original resume file from every submission; their details and history stay."}</p>
              <form action={deleteCandidateFiles.bind(null, id)} className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="confirm" value="yes" /> Delete the files. This cannot be undone.</label>
                <button className="btn btn-sm btn-danger" type="submit">Delete resume files</button>
              </form>
            </Card>
          )}

          {manage && (
            <Card>
              <h2 className="h-section mb-3">Do not submit</h2>
              {c.doNotSubmit ? (
                <form action={setDoNotSubmit.bind(null, id, false)} className="flex flex-wrap items-end gap-2">
                  <Field label="Why is it safe to submit them again?" hint="Optional. It goes into the notes."><input className="input !w-56" name="reason" maxLength={300} /></Field>
                  <button className="btn btn-sm" type="submit">Allow submitting</button>
                </form>
              ) : (
                <form action={setDoNotSubmit.bind(null, id, true)} className="flex flex-wrap items-end gap-2">
                  <Field label="Reason" hint="They cannot be added to any requisition while this is on."><input className="input !w-56" name="reason" required minLength={3} maxLength={300} placeholder="Blacklisted, or already placed" /></Field>
                  <button className="btn btn-sm btn-danger" type="submit">Mark do-not-submit</button>
                </form>
              )}
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
