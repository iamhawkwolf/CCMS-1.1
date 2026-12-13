import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { getClientFor, requireStaff } from "@/lib/auth/context";
import { loadSettings } from "@/lib/features/server";
import { resolveFeature } from "@/lib/features/resolve";
import { can } from "@/lib/auth/permissions";
import { allowedNextStages, STAGE_LABEL } from "@/lib/requisition/stages";
import { PRIORITY_LABEL, SOURCE_LABEL, STATUS_LABEL, ageDays, availableActions, budgetLabel, deadlineDays, experienceLabel, isOverdue, parseSkills, type StatusAction } from "@/lib/requisition/rules";
import { eligibleOwners, loadTimeline } from "@/lib/services/requisition-admin";
import { suggestFromPool } from "@/lib/services/candidate";
import { scoreCandidate } from "@/lib/candidate/match";
import { listNewFiles } from "@/lib/services/resume-intake";
import { listPacks, packLink } from "@/lib/services/share-pack";
import { reasonLabel, trackerSummary } from "@/lib/requisition/review";
import { emailBaseUrl } from "@/lib/email/base-url";
import { revokeSharedPack } from "../share-actions";
import { InterviewPanel, type InterviewWithBits } from "../interview-panel";
import { OfferPanel } from "../offer-panel";
import { JobLinkPanel } from "../job-link-panel";
import { listApplications, listJobLinks } from "@/lib/services/job-link";
import type { Offer } from "@prisma/client";
import { interviewLink } from "@/lib/services/interview";
import { offerLink } from "@/lib/services/offer";
import { ResumeUploader } from "@/components/resume-uploader";

// Reading a resume (and a scan) can take a while.
export const maxDuration = 60;
import { StageBadge } from "@/components/stage";
import { Badge, Card, Empty, Field, Notice, PageHeader, fmtDate } from "@/components/ui";
import { SectionJump } from "@/components/section-jump";
import { ConfirmButton } from "@/components/confirm-button";
import { ScrollToMessage } from "@/components/scroll-to-message";
import { SizedFileInput } from "@/components/sized-file-input";
import { MAX_JD_BYTES } from "@/lib/jd/file";
import { addJd, approveAndShare, assignRecruiter, changeRequisitionStatus, addFromPool, changeStage, duplicateRequisition, revokeLink, submitProfile, updateRequisition, rereadResume, discardResume, importFromClientStorage, addStaffComment } from "../actions";
import { RequisitionFields } from "../fields";

const ACTION_BUTTON: Record<StatusAction, { label: string; danger?: boolean; hint: string }> = {
  HOLD: { label: "Put on hold", hint: "Pauses chasing. Candidates cannot be added until it is reopened." },
  CANCEL: { label: "Cancel requisition", danger: true, hint: "The client no longer needs it. You can reopen it later." },
  REOPEN: { label: "Reopen", hint: "Brings it back to Open, for example after a hold, or if a joiner dropped out." },
};

export const metadata: Metadata = { title: "Requisition" };

const JUMPS = [
  { id: "sec-profiles", label: "Candidates" },
  { id: "sec-pool", label: "Suggest from pool" },
  { id: "sec-shared", label: "Shared with client" },
  { id: "sec-jd", label: "Job description" },
  { id: "sec-activity", label: "Activity" },
  { id: "sec-requirement", label: "Requirement" },
  { id: "sec-manage", label: "Manage" },
];

export default async function RequisitionPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; notice?: string; upload?: string; storage?: string }> }) {
  const ctx = await requireStaff();
  const [{ id }, { error, notice, upload, storage }] = await Promise.all([params, searchParams]);
  const req = await db.requisition.findFirst({
    where: { id, consultancyId: ctx.consultancyId },
    include: {
      client: true,
      owner: { select: { name: true } },
      profiles: { orderBy: { submittedAt: "desc" }, include: { events: { orderBy: { at: "desc" }, take: 3 }, interviews: { orderBy: { scheduledAt: "desc" }, take: 1 } } },
      jds: { orderBy: { createdAt: "desc" }, include: { shareLinks: { orderBy: { createdAt: "desc" }, include: { _count: { select: { views: true } }, views: { orderBy: { viewedAt: "desc" }, take: 1 } } } } },
    },
  });
  if (!req || !(await getClientFor(ctx, req.clientId))) notFound();
  const s = await loadSettings(ctx.consultancyId, req.clientId);
  if (!resolveFeature("requisition_tracker", ctx.plan, s.account, s.client).enabled) notFound();
  const draft = upload ? await db.resumeUpload.findFirst({ where: { id: upload, consultancyId: ctx.consultancyId, requisitionId: id } }) : null;
  const pre = (draft?.extracted ?? {}) as Record<string, string | number | null>;
  const dv = (k: string) => (typeof pre[k] === "string" || typeof pre[k] === "number" ? pre[k] : "") as string | number;
  const list = (k: string): string[] => (Array.isArray((draft?.extracted as Record<string, unknown> | undefined)?.[k]) ? ((draft!.extracted as Record<string, unknown>)[k] as unknown[]).filter((x): x is string => typeof x === "string") : []);
  const unsure = new Set<string>(((draft?.confidence ?? {}) as { unsure?: string[] }).unsure ?? []);
  const chk = (field: string): string | undefined => (unsure.has(field) ? "Check this: the reader was unsure." : undefined);
  const manageResumes = can(ctx.role, "requisitions.manage");
  const [queue, connections] = manageResumes
    ? await Promise.all([
        db.resumeUpload.findMany({ where: { consultancyId: ctx.consultancyId, requisitionId: id }, orderBy: { createdAt: "asc" }, take: 100 }),
        db.storageConnection.findMany({ where: { consultancyId: ctx.consultancyId, OR: [{ clientId: null }, { clientId: req.clientId }] }, orderBy: { name: "asc" }, select: { id: true, name: true, endpoint: true, region: true, bucket: true, prefix: true, accessKeyEnc: true, secretKeyEnc: true, consultancyId: true } }),
      ])
    : [[], []];
  const [packs, packBase] = manageResumes ? await Promise.all([listPacks(ctx, id), emailBaseUrl()]) : [[], null];
  // T31: how well each submitted profile fits this requisition. Skills and place come from the candidate record, the rest from what was submitted.
  const candRows = await db.candidate.findMany({ where: { id: { in: req.profiles.map((p) => p.candidateId).filter((x): x is string => !!x) } }, select: { id: true, skills: true, location: true } });
  const candBy = new Map(candRows.map((c) => [c.id, c]));
  const fit = new Map(req.profiles.map((p) => {
    const c = p.candidateId ? candBy.get(p.candidateId) : undefined;
    return [p.id, scoreCandidate(req, { skills: c?.skills ?? [], location: c?.location ?? null, experienceYears: p.experienceYears === null ? null : Number(p.experienceYears), noticeDays: p.noticeDays, expectedCtc: p.expectedCtc })] as const;
  }));
  // The same score for the resume just read, so the recruiter sees the fit before submitting.
  const num = (k: string): number | null => { const n = parseFloat(String(dv(k))); return Number.isFinite(n) ? n : null; };
  const draftFit = draft ? scoreCandidate(req, { skills: list("skills").length ? list("skills") : parseSkills(String(dv("skills"))), location: String(dv("location")) || null, experienceYears: num("experienceYears"), noticeDays: num("noticeDays"), expectedCtc: num("expectedCtc") }) : null;
  const jobLinksOn = manageResumes && resolveFeature("job_links", ctx.plan, s.account, s.client).enabled;
  const [jobLinks, jobApplications] = jobLinksOn ? await Promise.all([listJobLinks(ctx, id, packBase), listApplications(ctx, id)]) : [[], []];
  const tracker = trackerSummary(req.profiles.map((p) => ({ id: p.id, name: p.name, stage: p.stage, submittedAt: p.submittedAt })), new Date());
  const commentRows = await db.profileComment.findMany({ where: { profile: { requisitionId: id } }, orderBy: { createdAt: "asc" }, take: 500 });
  const threads = new Map<string, typeof commentRows>();
  for (const c of commentRows) threads.set(c.profileId, [...(threads.get(c.profileId) ?? []), c]);
  const ivRows: InterviewWithBits[] = await db.interview.findMany({ where: { profile: { requisitionId: id } }, include: { slots: { orderBy: { startsAt: "asc" } }, feedbacks: { orderBy: { createdAt: "asc" } } }, orderBy: { round: "asc" } });
  const ivBy = new Map<string, InterviewWithBits[]>();
  for (const v of ivRows) ivBy.set(v.profileId, [...(ivBy.get(v.profileId) ?? []), v]);
  const offerRows: Offer[] = await db.offer.findMany({ where: { profile: { requisitionId: id } }, orderBy: { createdAt: "desc" } });
  const offerBy = new Map<string, Offer[]>();
  for (const o of offerRows) offerBy.set(o.profileId, [...(offerBy.get(o.profileId) ?? []), o]);
  const offerTemplates = manageResumes ? await db.docTemplate.findMany({ where: { consultancyId: ctx.consultancyId, kind: "OFFER", archivedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true } }) : [];
  let storageFiles: Awaited<ReturnType<typeof listNewFiles>> | null = null;
  let storageError: string | null = null;
  const chosen = storage ? connections.find((c) => c.id === storage) : undefined;
  if (chosen && req.status === "OPEN") {
    try {
      storageFiles = await listNewFiles(ctx.consultancyId, chosen);
    } catch (e) {
      storageError = e instanceof Error ? e.message : "Could not list that storage.";
    }
  }
  const mask = resolveFeature("number_masking", ctx.plan, s.account, s.client).enabled;
  const mark = resolveFeature("jd_watermark", ctx.plan, s.account, s.client).enabled;
  const base = process.env.APP_URL ?? "http://localhost:3000";
  const bound = (profileId: string) => changeStage.bind(null, id, profileId);
  const now = new Date();
  const manage = can(ctx.role, "requisitions.manage");
  const [owners, timeline, suggestions] = await Promise.all([manage ? eligibleOwners(ctx, req.clientId) : Promise.resolve([]), loadTimeline(ctx, id), manage && req.status === "OPEN" ? suggestFromPool(ctx, req) : Promise.resolve([])]);
  const ended = req.status === "CLOSED" || req.status === "CANCELLED";
  const age = ageDays(req.createdAt, ended ? (req.closedAt ?? req.statusChangedAt) : null, now);
  const overdue = isOverdue(req, now);
  const left = deadlineDays(req, now);
  const exp = experienceLabel(req.experienceMin, req.experienceMax);
  const budget = budgetLabel(req.budgetMin, req.budgetMax);

  return (
    <>
      <PageHeader eyebrow={req.client.name} title={req.title} back="/app/requisitions">
        <Badge tone={req.status === "OPEN" ? "green" : req.status === "ON_HOLD" ? "blue" : "dim"}>{STATUS_LABEL[req.status]}</Badge>
        {req.department && <Badge tone="dim">{req.department}</Badge>}
        {req.priority !== "NORMAL" && <Badge tone={req.priority === "LOW" ? "dim" : "blue"}>{PRIORITY_LABEL[req.priority]} priority</Badge>}
        <Badge tone="blue">{req.openings} opening{req.openings > 1 ? "s" : ""}</Badge>
        {req.deadline && (overdue ? <Badge tone="red">{-left!} day{left === -1 ? "" : "s"} past deadline</Badge> : <Badge tone="blue">By {fmtDate(req.deadline)}</Badge>)}
        <Badge tone={!ended && age >= 60 ? "red" : "dim"}>{ended ? `Took ${age} day${age === 1 ? "" : "s"}` : `${age} day${age === 1 ? "" : "s"} old`}</Badge>
      </PageHeader>
      {error && <ScrollToMessage><p role="alert" className="badge b-red" style={{ textTransform: "none" }}>{error}</p></ScrollToMessage>}
      {notice && <ScrollToMessage><Notice tone="blue">{notice}</Notice></ScrollToMessage>}
      {(req.status === "ON_HOLD" || req.status === "CANCELLED") && (
        <div className="mb-4"><Notice tone="blue">{STATUS_LABEL[req.status]}{req.statusChangedAt ? ` on ${fmtDate(req.statusChangedAt)}` : ""}{req.statusReason ? `: ${req.statusReason}` : "."}</Notice></div>
      )}

      <SectionJump sections={JUMPS} />
      <Card className="mb-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="h-section">Where the candidates are</h2>
          {tracker.oldestAwaitingDays !== null ? <Badge tone={tracker.oldestAwaitingDays >= 7 ? "red" : "blue"}>{tracker.awaiting.length} waiting on the client, longest {tracker.oldestAwaitingDays} day{tracker.oldestAwaitingDays === 1 ? "" : "s"}</Badge> : <Badge tone="green">Nothing waiting on the client</Badge>}
        </div>
        <ol className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6" aria-label="Candidates per stage">
          {tracker.counts.map((c) => <li key={c.stage} className="glass-flat px-3 py-2 text-center"><div className="num text-[1.6rem] leading-none">{c.n}</div><div className="faint mt-1 text-xs">{c.stage === "SUBMITTED" ? "Awaiting review" : c.label}</div></li>)}
        </ol>
        {tracker.awaiting.length > 0 && <p className="faint mt-3 text-xs">Waiting: {tracker.awaiting.map((a) => `${a.name} (${a.days}d)`).join(", ")}</p>}
      </Card>

      <div className="grid gap-5 xl:grid-cols-[2fr_1fr]">
        <div className="grid content-start gap-5">
          <Card>
            <h2 id="sec-profiles" className="h-section mb-3 scroll-mt-24">Profiles ({req.profiles.length})</h2>
            {req.profiles.length === 0 ? <Empty title="No profiles yet" hint="Add a candidate below. Your client sees them instantly in the portal." /> : (
              <ul className="grid gap-3">
                {req.profiles.map((p) => {
                  const next = allowedNextStages(p.stage);
                  const last = p.events[0];
                  return (
                    <li key={p.id} className="glass-flat p-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="font-semibold">{p.name}</div>
                          <div className="faint text-xs">{[p.currentCompany, p.experienceYears ? `${p.experienceYears} yrs` : null, p.expectedCtc ? `expects ₹${p.expectedCtc.toLocaleString("en-IN")}` : null, p.noticeDays != null ? `${p.noticeDays}d notice` : null].filter(Boolean).join(" · ")}</div>
                        </div>
                        <StageBadge stage={p.stage} />
                      </div>
                      {fit.get(p.id)!.score > 0 || fit.get(p.id)!.reasons.length > 0 ? (
                        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                          <Badge tone={fit.get(p.id)!.score >= 70 ? "green" : fit.get(p.id)!.score >= 40 ? "blue" : "red"}>{fit.get(p.id)!.score}% match with this requisition</Badge>
                          <span className="dim">{[...fit.get(p.id)!.reasons, ...fit.get(p.id)!.gaps].join(" · ")}</span>
                        </div>
                      ) : null}
                      {p.resumeKey && <p className="mt-1 text-xs"><a className="link" href={`/api/resume/${p.id}`}>Download original resume</a></p>}
                      {p.clientComment && <p className="dim mt-2 text-sm">Client: {p.clientComment}</p>}
                      {p.interviews[0] && <p className="faint mt-1 text-xs">Interview {fmtDate(p.interviews[0].scheduledAt)}</p>}
                      {last && <p className="faint mt-1 text-xs">Last update {fmtDate(last.at)}</p>}
                      <InterviewPanel requisitionId={id} profileId={p.id} stage={p.stage} interviews={ivBy.get(p.id) ?? []} canArrange={manage && req.status === "OPEN"} bookingLink={(iid) => (packBase ? interviewLink(packBase, iid) : null)} now={new Date()} />
                      <OfferPanel requisitionId={id} profileId={p.id} stage={p.stage} offers={offerBy.get(p.id) ?? []} templates={offerTemplates} canManage={manage && req.status !== "CANCELLED"} candidateLink={(oid) => (packBase ? offerLink(packBase, oid) : null)} defaultGuarantee={req.client.guaranteeDays} />
                      {p.rejectionReason && <p className="dim mt-1 text-xs">Rejected: {reasonLabel(p.rejectionReason) ?? p.rejectionReason}</p>}
                      <details className="mt-2">
                        <summary className="cursor-pointer text-xs font-medium">Conversation ({(threads.get(p.id) ?? []).length})</summary>
                        <ul className="mt-2 grid gap-2">
                          {(threads.get(p.id) ?? []).map((c) => (
                            <li key={c.id} className="rounded-lg border p-2 text-sm" style={{ borderColor: "var(--line)" }}>
                              <p className="whitespace-pre-line">{c.body}</p>
                              <p className="faint mt-1 text-xs">{c.side === "CLIENT" ? "Client" : "Staff"}: {c.authorName} · {fmtDate(c.createdAt)} {c.internal && <Badge tone="blue">Internal: the client cannot see this</Badge>}</p>
                            </li>
                          ))}
                        </ul>
                        {manage && (
                          <form action={addStaffComment.bind(null, id, p.id)} className="mt-2 grid gap-2">
                            <textarea className="input" name="body" rows={2} maxLength={1000} aria-label="Comment" placeholder="Write a comment" required />
                            <label className="flex items-center gap-2 text-xs"><input type="checkbox" name="internal" value="yes" /> Internal note: only staff can see it</label>
                            <div><button className="btn btn-sm" type="submit">Add comment</button></div>
                          </form>
                        )}
                      </details>
                      {next.length > 0 && (
                        <form action={bound(p.id)} className="mt-3 flex flex-wrap items-center gap-2">
                          <input className="input !w-48" name="comment" placeholder={next.includes("REJECTED") ? "Comment (needed to reject)" : "Comment (optional)"} aria-label="Comment" />
                          {next.includes("INTERVIEW_SCHEDULED") && <label className="flex items-center gap-2 text-xs"><span className="dim">Interview time (only for Interview scheduled)</span><input className="input !w-48" type="datetime-local" name="interviewAt" /></label>}
                          {next.filter((n) => n !== "JOINED").map((n) => <ConfirmButton key={n} className={`btn btn-sm ${n === "REJECTED" ? "btn-danger" : ""}`} name="to" value={n} confirm={n === "REJECTED" ? `Reject ${p.name}? The client can see the outcome.` : undefined}>{STAGE_LABEL[n]}</ConfirmButton>)}
                          {next.includes("JOINED") && <span className="faint text-xs">Joined is recorded from the accepted offer, below.</span>}
                        </form>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          {manage && req.status === "OPEN" && (
            <Card>
              <h2 id="sec-pool" className="h-section mb-1 scroll-mt-24">Suggest from pool</h2>
              <p className="dim mb-3 text-sm">People already in your candidate pool who fit this requisition&apos;s skills and location, best match first. Anyone marked do-not-submit or already on it is left out.</p>
              {req.skills.length === 0 && !req.location ? <p className="faint text-sm">Add skills or a location under Edit details to get suggestions.</p> : suggestions.length === 0 ? <p className="faint text-sm">Nobody in the pool matches yet.</p> : (
                <ul className="grid gap-3">
                  {suggestions.map(({ candidate: c, match }) => (
                    <li key={c.id} className="glass-flat flex flex-wrap items-center justify-between gap-3 p-3">
                      <div className="min-w-0">
                        <Link href={`/app/candidates/${c.id}`} className="font-semibold hover:underline">{c.name}</Link>
                        <div className="faint text-xs">{[c.currentCompany, c.location, c.experienceYears !== null ? `${c.experienceYears} yrs` : null, c.expectedCtc ? `expects ₹${c.expectedCtc.toLocaleString("en-IN")}` : null].filter(Boolean).join(" · ")}</div>
                        <div className="dim mt-1 text-xs">{match.reasons.join(", ")}{match.gaps.length ? ` · ${match.gaps.join(", ")}` : ""}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge tone={match.score >= 70 ? "green" : "blue"}>{match.score}% match</Badge>
                        {!c.consented && <Badge tone="dim">No consent record</Badge>}
                        {c.consented ? (
                          <form action={addFromPool.bind(null, id, c.id)}><ConfirmButton className="btn btn-sm btn-primary" confirm={`Share ${c.name} with the client now? They will see this profile straight away.`} pendingText="Submitting...">Submit to client</ConfirmButton></form>
                        ) : (
                          <form action={addFromPool.bind(null, id, c.id)} className="flex flex-wrap items-center gap-2">
                            <input className="input !w-56" name="reason" required minLength={5} maxLength={200} aria-label={`Why submit ${c.name} without a consent record?`} placeholder="Why submit without consent?" />
                            <ConfirmButton className="btn btn-sm btn-primary" confirm={`${c.name} has no consent record. Share anyway? Your reason will be saved in the audit log.`} pendingText="Submitting...">Submit anyway</ConfirmButton>
                          </form>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}

          {manage && (queue.length > 0 || (req.status === "OPEN" && connections.length > 0)) && (
            <Card>
              <h2 className="h-section mb-1">Resumes waiting for review ({queue.length})</h2>
              <p className="dim mb-3 text-sm">Each one has been read and is waiting for you to check it and submit the profile. Nothing reaches the client until you do.</p>
              {queue.length > 0 && (
                <ul className="mb-4 grid gap-3">
                  {queue.map((q) => {
                    const conf = (q.confidence ?? {}) as { unsure?: string[]; scanned?: boolean };
                    const ex = (q.extracted ?? {}) as Record<string, unknown>;
                    return (
                      <li key={q.id} className="glass-flat flex flex-wrap items-center justify-between gap-3 p-3">
                        <div className="min-w-0">
                          <div className="truncate font-semibold">{typeof ex.name === "string" && ex.name ? ex.name : q.fileName}</div>
                          <div className="faint text-xs">{q.fileName} · {q.source === "S3" ? "from client storage" : "uploaded"} · {fmtDate(q.createdAt)}{q.rereadAt ? " · read again" : ""}</div>
                          <div className="mt-1 flex flex-wrap gap-1">
                            {conf.scanned && <Badge tone="blue">Scan: fill by hand</Badge>}
                            {q.ocr && <Badge tone="blue">Read from a scan</Badge>}
                            {(conf.unsure?.length ?? 0) > 0 && <Badge tone="blue">{conf.unsure!.length} to check</Badge>}
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Link className="btn btn-sm btn-primary" href={`/app/requisitions/${id}?upload=${q.id}`}>Review</Link>
                          <form action={rereadResume.bind(null, id, q.id)}><button className="btn btn-sm" type="submit">Read again</button></form>
                          <form action={discardResume.bind(null, id, q.id)}><button className="btn btn-sm btn-danger" type="submit">Discard</button></form>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
              {req.status === "OPEN" && connections.length > 0 && (
                <div className="border-t pt-3" style={{ borderColor: "var(--line)" }}>
                  <h3 className="mb-2 text-sm font-medium">Import from the client&apos;s storage</h3>
                  <div className="mb-2 flex flex-wrap gap-2">
                    {connections.map((c) => <Link key={c.id} href={`/app/requisitions/${id}?storage=${c.id}`} className="chip" aria-current={storage === c.id ? "true" : undefined}>{c.name}</Link>)}
                  </div>
                  {storageError && <p role="alert" className="badge b-red mb-2" style={{ textTransform: "none" }}>{storageError}</p>}
                  {storageFiles && (storageFiles.length === 0 ? <p className="faint text-sm">No new PDF or Word files in that folder.</p> : (
                    <form action={importFromClientStorage.bind(null, id, storage!)} className="grid gap-2">
                      <ul className="grid max-h-64 gap-1 overflow-auto text-sm">
                        {storageFiles.slice(0, 100).map((o) => <li key={o.key}><label className="flex items-center gap-2"><input type="checkbox" name="key" value={o.key} /> <span className="min-w-0 truncate">{o.key}</span><span className="faint text-xs">{Math.max(1, Math.round(o.size / 1024))} KB</span></label></li>)}
                      </ul>
                      <div className="flex flex-wrap items-center gap-2"><button className="btn btn-sm btn-primary" type="submit">Import ticked files (up to 10 at a time)</button><span className="faint text-xs">These files are read here only; they are never sent to an outside reader.</span></div>
                    </form>
                  ))}
                </div>
              )}
            </Card>
          )}

          {manage && (
            <Card>
              <h2 id="sec-shared" className="h-section mb-1 scroll-mt-24">Shared with the client</h2>
              <p className="dim mb-3 text-sm">Send several candidates as one tracked link. The client sees masked sheets only: no phone, email, address or original resume.</p>
              {req.status === "OPEN" && req.profiles.some((p) => p.stage !== "REJECTED") && (
                <form method="get" action={`/app/requisitions/${id}/share`} className="mb-4 grid gap-2">
                  <ul className="grid gap-1 text-sm">
                    {req.profiles.filter((p) => p.stage !== "REJECTED").map((p) => <li key={p.id}><label className="flex items-center gap-2"><input type="checkbox" name="p" value={p.id} /> {p.name} <StageBadge stage={p.stage} /></label></li>)}
                  </ul>
                  <div><button className="btn btn-sm btn-primary" type="submit">Review and share the ticked</button></div>
                </form>
              )}
              {packs.length === 0 ? <p className="faint text-sm">Nothing shared yet.</p> : (
                <ul className="grid gap-3">
                  {packs.map((k) => (
                    <li key={k.id} className="glass-flat p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span><Badge tone={k.state === "live" ? "green" : "dim"}>{k.state === "live" ? "Live" : k.state === "expired" ? "Expired" : "Withdrawn"}</Badge> <span className="ml-1 font-medium">{k.count} candidate{k.count === 1 ? "" : "s"}</span> <span className="faint">· {fmtDate(k.createdAt)}{k.expiresAt ? ` · until ${fmtDate(k.expiresAt)}` : ""}</span></span>
                        {k.state === "live" && <form action={revokeSharedPack.bind(null, id, k.id)}><button className="btn btn-sm btn-danger" type="submit">Withdraw the link</button></form>}
                      </div>
                      {k.state === "live" && packBase && <code className="dim mt-2 block break-all text-xs">{packLink(packBase, k.id)}</code>}
                      <p className="faint mt-2 text-xs">Opened {k.views} time{k.views === 1 ? "" : "s"}{k.lastViewedAt ? `, last ${k.lastViewedAt.toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" })}` : ""}. Candidates looked at: {k.perProfile.filter((x) => x.views > 0).map((x) => `${x.name} (${x.views})`).join(", ") || "none yet"}.</p>
                      {k.deliveries.length > 0 && <ul className="faint mt-1 text-xs">{k.deliveries.map((d, i) => <li key={i}>{d.channel === "EMAIL" ? "Email" : "WhatsApp"} to {d.to}: {d.status === "SENT" ? `sent${d.sentAt ? ` ${fmtDate(d.sentAt)}` : ""}` : d.status.toLowerCase()}{d.error ? ` (${d.error})` : ""}</li>)}</ul>}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}

          {jobLinksOn && <JobLinkPanel requisitionId={id} open={req.status === "OPEN"} links={jobLinks} applications={jobApplications} canSend={!!packBase} baseKnown={!!packBase} />}

          <Card>
            <h2 id="submit-profile" className="h-section mb-1 scroll-mt-24">Submit a profile</h2>
            {req.status !== "OPEN" && <div className="mb-4"><Notice tone="blue">This requisition is {STATUS_LABEL[req.status].toLowerCase()}, so candidates cannot be added. {manage ? "Reopen it from the Manage card to add more." : "Ask an admin or the recruiter to reopen it."}</Notice></div>}
            <p className="dim mb-4 text-sm">Duplicates are caught by phone number or email.</p>
            {manage && req.status === "OPEN" && (
              <div className="mb-5 rounded-lg border border-dashed p-3">
                <ResumeUploader requisitionId={id} mode={process.env.BLOB_READ_WRITE_TOKEN ? "blob" : "server"} prefix={`${ctx.consultancyId}/resumes`} />
              </div>
            )}
            {draft && <Notice>Read from {draft.fileName}{(draft.confidence as { scanned?: boolean } | null)?.scanned ? ". It looks like a scan and no text could be read: fill the details in by hand, the file is still attached." : draft.ocr ? ". It was a scan, read by the scan reader." : "."} Check every field below: these are guesses.{unsure.size ? " Fields marked \"check this\" were the weakest." : ""}</Notice>}
            {draftFit && (
              <div className="glass-flat mb-4 flex flex-wrap items-center gap-2 p-4 text-sm">
                <Badge tone={draftFit.score >= 70 ? "green" : draftFit.score >= 40 ? "blue" : "red"}>{draftFit.score}% match with this requisition</Badge>
                <span className="dim">{[...draftFit.reasons, ...draftFit.gaps].join(" · ") || "Add skills and a location to the requisition to score resumes."}</span>
              </div>
            )}
            <form key={draft?.id ?? "blank"} action={submitProfile.bind(null, id)} className="grid gap-4 sm:grid-cols-2">
              <fieldset disabled={req.status !== "OPEN"} className="contents">
              {draft && <input type="hidden" name="uploadId" value={draft.id} />}
              <Field label="Name" hint={chk("name")}><input className="input" name="name" required defaultValue={dv("name")} /></Field>
              <Field label="Current company" hint={chk("currentCompany")}><input className="input" name="currentCompany" defaultValue={dv("currentCompany")} /></Field>
              <Field label="Phone" hint={chk("phone")}><input className="input" name="phone" inputMode="tel" defaultValue={dv("phone")} /></Field>
              <Field label="Email" hint={chk("email")}><input className="input" name="email" type="email" defaultValue={dv("email")} /></Field>
              <Field label="Location"><input className="input" name="location" defaultValue={dv("location")} /></Field>
              <Field label="Skills" hint="Separate with commas."><input className="input" name="skills" defaultValue={list("skills").join(", ")} /></Field>
              <Field label="Experience (years)" hint={chk("experienceYears")}><input className="input" name="experienceYears" type="number" step="0.5" min={0} defaultValue={dv("experienceYears")} /></Field>
              <Field label="Notice period (days)"><input className="input" name="noticeDays" type="number" min={0} defaultValue={dv("noticeDays")} /></Field>
              <Field label="Current CTC (₹)"><input className="input" name="currentCtc" type="number" min={0} defaultValue={dv("currentCtc")} /></Field>
              <Field label="Expected CTC (₹)"><input className="input" name="expectedCtc" type="number" min={0} defaultValue={dv("expectedCtc")} /></Field>
              <Field label="Education" hint="One per line."><textarea className="input" name="education" rows={3} defaultValue={list("education").join("\n")} /></Field>
              <Field label="Previous employers" hint="One per line."><textarea className="input" name="employers" rows={3} defaultValue={list("employers").join("\n")} /></Field>
              <Field label="Current role"><input className="input" name="currentTitle" defaultValue={dv("currentTitle")} /></Field>
              <Field label="Languages" hint="Separate with commas."><input className="input" name="languages" defaultValue={list("languages").join(", ")} /></Field>
              <div className="sm:col-span-2"><Field label="Work history" hint="One job per line, with its dates. Kept on the candidate; never shown to the client."><textarea className="input" name="workHistory" rows={Math.min(8, Math.max(4, list("experience").length + 1))} defaultValue={list("experience").join("\n")} /></Field></div>
              <Field label="Certifications" hint="One per line."><textarea className="input" name="certifications" rows={4} defaultValue={list("certifications").join("\n")} /></Field>
              <Field label="Summary"><textarea className="input" name="summary" rows={4} defaultValue={dv("summary")} /></Field>
              <Field label="Resume link"><input className="input" name="resumeUrl" type="url" pattern="https?://.+" /></Field>
              <div className="flex items-end"><button className="btn btn-primary" type="submit">Submit to client</button></div>
              </fieldset>
            </form>
          </Card>

          <Card>
            <h2 id="sec-activity" className="h-section mb-1 scroll-mt-24">Activity</h2>
            <p className="dim mb-4 text-sm">Everything that happened on this requisition, newest first: changes to it and every candidate's stage.</p>
            {timeline.length === 0 ? <p className="faint text-sm">Nothing recorded yet.</p> : (
              <ol className="grid gap-0">
                {timeline.map((t) => (
                  <li key={t.id} className="flex gap-3 border-t py-3 first:border-t-0 first:pt-0" style={{ borderColor: "var(--line)" }}>
                    <span aria-hidden className="mt-1.5 h-2 w-2 shrink-0 rounded-full" style={{ background: { blue: "var(--blue)", green: "var(--green)", red: "var(--red)", dim: "var(--ink-2)" }[t.tone] }} />
                    <div className="min-w-0">
                      <div className="text-sm">{t.what}</div>
                      {t.note && <div className="dim text-sm">&ldquo;{t.note}&rdquo;</div>}
                      <div className="faint text-xs">{t.who} · <time dateTime={t.at.toISOString()}>{t.at.toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" })}</time></div>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>

        <div className="grid content-start gap-5">
          <Card>
            <h2 id="sec-requirement" className="h-section mb-3 scroll-mt-24">Requirement</h2>
            <dl className="grid gap-2 text-sm">
              {([
                ["Department", req.department],
                ["Came in by", SOURCE_LABEL[req.source]],
                ["Recruiter", req.owner?.name ?? "Not assigned"],
                ["Location", req.location],
                ["Experience", exp],
                ["Budget", budget],
                ["Longest notice", req.noticeMaxDays !== null ? `${req.noticeMaxDays} days` : null],
                ["Deadline", req.deadline ? fmtDate(req.deadline) : null],
                ["Logged", `${fmtDate(req.createdAt)} (${age} day${age === 1 ? "" : "s"}${ended ? " to finish" : " ago"})`],
              ] as Array<[string, string | null]>).map(([k, val]) => val && (
                <div key={k} className="flex justify-between gap-4"><dt className="faint">{k}</dt><dd className="text-right">{val}</dd></div>
              ))}
            </dl>
            {req.skills.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5">{req.skills.map((k) => <Badge key={k}>{k}</Badge>)}</div>}
            {req.notes && <p className="dim mt-3 whitespace-pre-line text-sm">{req.notes}</p>}
            {manage && (
              <details className="mt-4 border-t pt-3" style={{ borderColor: "var(--line)" }}>
                <summary className="cursor-pointer text-sm font-medium">Edit details</summary>
                <form action={updateRequisition.bind(null, id)} className="mt-3 grid gap-3 sm:grid-cols-2">
                  <RequisitionFields keepPortalSource={req.source === "PORTAL"} d={req} />
                  <div className="sm:col-span-2"><button className="btn btn-primary btn-sm" type="submit">Save changes</button></div>
                </form>
              </details>
            )}
          </Card>

          {manage && (
            <Card>
              <h2 id="sec-manage" className="h-section mb-3 scroll-mt-24">Manage</h2>
              <form action={assignRecruiter.bind(null, id)} className="mb-4 flex flex-wrap items-end gap-2">
                <Field label="Recruiter" hint={owners.length === 0 ? "Nobody is assigned to this client yet." : "Only people assigned to this client."}>
                  <select className="input !w-52" name="ownerId" defaultValue={req.ownerId ?? ""}>
                    <option value="">Not assigned</option>
                    {owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                  </select>
                </Field>
                <button className="btn btn-sm" type="submit">Assign</button>
              </form>
              <div className="grid gap-3 border-t pt-3" style={{ borderColor: "var(--line)" }}>
                {availableActions(req.status).map((a) => (
                  <form key={a} action={changeRequisitionStatus.bind(null, id, a)} className="flex flex-wrap items-end gap-2">
                    <Field label={`Reason to ${ACTION_BUTTON[a].label.toLowerCase()}`} hint={ACTION_BUTTON[a].hint}><input className="input !w-56" name="reason" required minLength={3} maxLength={300} placeholder="Why?" /></Field>
                    <button className={`btn btn-sm ${ACTION_BUTTON[a].danger ? "btn-danger" : ""}`} type="submit">{ACTION_BUTTON[a].label}</button>
                  </form>
                ))}
                <form action={duplicateRequisition.bind(null, id)}>
                  <button className="btn btn-sm" type="submit">Duplicate</button>
                  <span className="faint ml-2 text-xs">A new open requisition with the same details, none of the candidates.</span>
                </form>
              </div>
            </Card>
          )}

          <Card>
            <h2 id="sec-jd" className="h-section scroll-mt-24">Job description</h2>
            <p className="dim mb-3 mt-1 text-sm">
              {mask ? "Phone numbers and emails are masked automatically. " : "Masking is off for this client. "}
              {mark ? "Your name is stamped on the shared copy." : "Watermark is off for this client."}
            </p>
            {req.jds.map((jd) => (
              <div key={jd.id} className="glass-flat mb-3 p-3">
                <div className="mb-2 flex items-center justify-between"><span className="faint text-xs">Added {fmtDate(jd.createdAt)}</span>{jd.approved ? <Badge tone="green">Approved</Badge> : <Badge tone="blue">Review needed</Badge>}</div>
                <form action={approveAndShare.bind(null, id, jd.id)} className="grid gap-2">
                  <textarea className="input" name="maskedText" rows={7} defaultValue={jd.maskedText} aria-label="Masked JD text" />
                  <div className="flex flex-wrap items-center gap-2">
                    <select className="input !w-auto" name="days" defaultValue="14" aria-label="Link expiry"><option value="7">Expires in 7 days</option><option value="14">Expires in 14 days</option><option value="30">Expires in 30 days</option><option value="0">No expiry</option></select>
                    <button className="btn btn-sm btn-primary" type="submit">{jd.approved ? "Save and new link" : "Approve and create link"}</button>
                  </div>
                </form>
                {jd.shareLinks.map((l) => {
                  const live = !l.revokedAt && (!l.expiresAt || l.expiresAt > new Date());
                  return (
                    <div key={l.id} className="mt-3 border-t pt-3 text-xs" style={{ borderColor: "var(--glass-border)" }}>
                      <div className="flex items-center justify-between gap-2"><Badge tone={live ? "green" : "dim"}>{live ? "Live" : l.revokedAt ? "Revoked" : "Expired"}</Badge><span className="faint">{l._count.views} view{l._count.views === 1 ? "" : "s"}{l.views[0] ? ` · last ${fmtDate(l.views[0].viewedAt)}` : ""}</span></div>
                      <code className="dim mt-2 block break-all">{`${base}/share/${l.token}`}</code>
                      {live && <form action={revokeLink.bind(null, id, l.id)} className="mt-2"><button className="btn btn-sm btn-danger" type="submit">Revoke</button></form>}
                    </div>
                  );
                })}
              </div>
            ))}
            <form action={addJd.bind(null, id)} className="grid gap-2">
              <textarea className="input" name="text" rows={5} placeholder="Paste the JD text here, or upload a file below" aria-label="JD text" />
              <label className="faint text-xs">Or upload a PDF or Word (.docx) file, up to 4 MB. If you choose a file, it is used instead of the pasted text.</label>
              <SizedFileInput maxBytes={MAX_JD_BYTES} className="input" name="file" accept=".pdf,.docx" aria-label="JD file" />
              <button className="btn btn-sm" type="submit">Add JD</button>
            </form>
            <p className="faint mt-3 text-xs">Watermarks and masking deter leaks, but cannot stop someone retyping a number by hand.</p>
          </Card>
        </div>
      </div>
    </>
  );
}
