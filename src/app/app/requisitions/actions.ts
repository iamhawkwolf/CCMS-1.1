"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "@/lib/flash";
import { z } from "zod";
import { db } from "@/lib/db";
import { istToday } from "@/lib/time";
import type { Prisma } from "@prisma/client";
import { getClientFor, requireCan, requireStaff, type Ctx } from "@/lib/auth/context";
import { isFeatureOn } from "@/lib/features/server";
import { readJdFile } from "@/lib/jd/file";
import { addProfile, createJd, createShareLink, moveProfile } from "@/lib/services/requisition";
import { STAGES, type Stage } from "@/lib/requisition/stages";
import { LOGGABLE_SOURCES, STATUS_LABEL, changedFields, parseSkills, checkStatusChange, parseRequisitionForm, type StatusAction } from "@/lib/requisition/rules";
import { MAX_VIEWS_PER_USER, cleanViewName, parseListQuery, serializeListQuery } from "@/lib/requisition/list";
import { detailsToData, ownerIfEligible, recordEvent } from "@/lib/services/requisition-admin";
import { queueSafely } from "@/lib/notify";
import { audit } from "@/lib/audit";
import { diffCorrections } from "@/lib/resume/corrections";
import { parseLines } from "@/lib/resume/sections";
import { getStore } from "@/lib/storage";
import { importFromStorage, registerUploaded, rereadUpload } from "@/lib/services/resume-intake";
import { addProfileComment } from "@/lib/services/client-review";
import { checkThreadComment } from "@/lib/requisition/review";
import { parseIstDateTime } from "@/lib/interview/rules";

const num = z.preprocess((v) => (v === "" || v == null ? null : Number(v)), z.number().nonnegative().nullable());
const str = z.string().trim().transform((v) => (v === "" ? null : v)).nullable().optional();

async function loadReq(ctx: Ctx, id: string) {
  const req = await db.requisition.findFirst({ where: { id, consultancyId: ctx.consultancyId } });
  if (!req || !(await getClientFor(ctx, req.clientId))) return null;
  if (!(await isFeatureOn("requisition_tracker", ctx.consultancyId, ctx.plan, req.clientId))) return null;
  return req;
}

const back = (id: string, kind: "error" | "notice", msg: string): never => redirect(`/app/requisitions/${id}?${kind}=${encodeURIComponent(msg)}`);

/** T5.1 / T5.2 / T5.3: a consultant logs a requisition on a client's behalf, with every detail and (optionally) a recruiter. */
/** Answers a problem to the form itself, so what was typed stays and the message sits under the form. */
export async function createRequisition(_prev: { error?: string } | undefined, form: FormData): Promise<{ error?: string } | undefined> {
  const ctx = await requireCan("requisitions.manage");
  const fail = (msg: string): { error: string } => ({ error: msg });

  const details = parseRequisitionForm(Object.fromEntries(form), { allowedSources: LOGGABLE_SOURCES });
  if (!details.ok) return fail(details.error);

  if (details.value.deadline && new Date(details.value.deadline).getTime() < istToday(new Date()).getTime()) return fail("The deadline is in the past. Pick today or a later date.");
  const client = await getClientFor(ctx, String(form.get("clientId") ?? ""));
  if (!client) return fail("Choose one of your clients.");
  if (!(await isFeatureOn("requisition_tracker", ctx.consultancyId, ctx.plan, client.id))) return fail("Requisitions are switched off for that client.");

  const ownerId = String(form.get("ownerId") ?? "");
  const owner = ownerId ? await ownerIfEligible(ctx, client.id, ownerId) : null;
  if (ownerId && !owner) return fail(`That recruiter is not assigned to ${client.name}. Pick someone from the list under that client, or leave it blank.`);

  const req = await db.$transaction(async (tx) => {
    const r = await tx.requisition.create({ data: { ...detailsToData(details.value), consultancyId: ctx.consultancyId, clientId: client.id, createdById: ctx.userId, ownerId: owner?.id ?? null } });
    await recordEvent(tx, r.id, "CREATED", ctx.userId, { data: { source: r.source } });
    if (owner) await recordEvent(tx, r.id, "ASSIGNED", ctx.userId, { data: { from: null, to: owner.name, toId: owner.id } });
    return r;
  });
  await audit(ctx.consultancyId, ctx.userId, "requisition.create", "Requisition", req.id, { source: req.source, owner: owner?.id ?? null });
  if (owner && owner.id !== ctx.userId) await notifyOwner(ctx, req, owner.id, "requisition_assigned", { title: req.title, client: client.name, by: ctx.name, href: `/app/requisitions/${req.id}` });
  redirect(`/app/requisitions/${req.id}`);
}

/** In-app note to the recruiter. A problem queueing it never blocks the change itself. */
async function notifyOwner(ctx: Ctx, req: { id: string; clientId: string }, userId: string, template: string, payload: Prisma.InputJsonValue): Promise<void> {
  await queueSafely({ consultancyId: ctx.consultancyId, plan: ctx.plan, clientId: req.clientId, channel: "IN_APP", to: userId, template, payload });
}

/** T5.2: change the details after the fact. The history records which ones changed. */
export async function updateRequisition(requisitionId: string, form: FormData): Promise<void> {
  const ctx = await requireCan("requisitions.manage");
  const req = await loadReq(ctx, requisitionId);
  if (!req) redirect("/app/requisitions");
  const allowedSources = req.source === "PORTAL" ? [...LOGGABLE_SOURCES, "PORTAL" as const] : LOGGABLE_SOURCES;
  const details = parseRequisitionForm({ ...Object.fromEntries(form), ...(req.source === "PORTAL" ? { source: "PORTAL" } : {}) }, { allowedSources });
  if (!details.ok) return back(requisitionId, "error", details.error);

  const changed = changedFields(req, details.value);
  if (changed.length === 0) return back(requisitionId, "notice", "Nothing was changed.");
  await db.$transaction(async (tx) => {
    await tx.requisition.update({ where: { id: requisitionId }, data: detailsToData(details.value) });
    await recordEvent(tx, requisitionId, "UPDATED", ctx.userId, { data: { fields: changed } });
  });
  await audit(ctx.consultancyId, ctx.userId, "requisition.update", "Requisition", requisitionId, { fields: changed });
  revalidatePath(`/app/requisitions/${requisitionId}`);
  back(requisitionId, "notice", `Saved: ${changed.join(", ")}.`);
}

/** T5.3: set, change or clear the recruiter. Only staff assigned to the client qualify. */
export async function assignRecruiter(requisitionId: string, form: FormData): Promise<void> {
  const ctx = await requireCan("requisitions.manage");
  const req = await loadReq(ctx, requisitionId);
  if (!req) redirect("/app/requisitions");
  const ownerId = String(form.get("ownerId") ?? "");
  const owner = ownerId ? await ownerIfEligible(ctx, req.clientId, ownerId) : null;
  if (ownerId && !owner) return back(requisitionId, "error", "That person is not assigned to this client, so they cannot be the recruiter. Assign them to the client first.");
  if ((owner?.id ?? null) === req.ownerId) return back(requisitionId, "notice", "The recruiter is unchanged.");

  const before = req.ownerId ? await db.user.findUnique({ where: { id: req.ownerId }, select: { name: true } }) : null;
  await db.$transaction(async (tx) => {
    await tx.requisition.update({ where: { id: requisitionId }, data: { ownerId: owner?.id ?? null } });
    await recordEvent(tx, requisitionId, "ASSIGNED", ctx.userId, { data: { from: before?.name ?? null, to: owner?.name ?? null, toId: owner?.id ?? null } });
  });
  await audit(ctx.consultancyId, ctx.userId, "requisition.assign", "Requisition", requisitionId, { from: req.ownerId, to: owner?.id ?? null });
  if (owner && owner.id !== ctx.userId) await notifyOwner(ctx, req, owner.id, "requisition_assigned", { title: req.title, by: ctx.name, href: `/app/requisitions/${requisitionId}` });
  revalidatePath(`/app/requisitions/${requisitionId}`);
  back(requisitionId, "notice", owner ? `Assigned to ${owner.name}.` : "Recruiter cleared.");
}

/** T5.4: hold, cancel or reopen, always with a reason. */
export async function changeRequisitionStatus(requisitionId: string, action: StatusAction, form: FormData): Promise<void> {
  const ctx = await requireCan("requisitions.manage");
  const req = await loadReq(ctx, requisitionId);
  if (!req) redirect("/app/requisitions");
  if (!(["HOLD", "CANCEL", "REOPEN"] as const).includes(action)) return;
  const checked = checkStatusChange(req.status, action, String(form.get("reason") ?? ""));
  if (!checked.ok) return back(requisitionId, "error", checked.error);

  const now = new Date();
  const { to, reason } = checked.value;
  const kind = action === "HOLD" ? "HELD" : action === "CANCEL" ? "CANCELLED" : "REOPENED";
  const done = await db.$transaction(async (tx) => {
    // The status in the where clause stops two people changing it at once from both succeeding.
    const res = await tx.requisition.updateMany({ where: { id: requisitionId, status: req.status }, data: { status: to, statusReason: reason, statusChangedAt: now, closedAt: action === "CANCEL" ? now : action === "REOPEN" ? null : req.closedAt } });
    if (res.count !== 1) return false;
    await recordEvent(tx, requisitionId, kind, ctx.userId, { reason, data: { from: req.status, to } });
    return true;
  });
  if (!done) return back(requisitionId, "error", "Someone else just changed this requisition. Check its status and try again.");
  await audit(ctx.consultancyId, ctx.userId, `requisition.${action.toLowerCase()}`, "Requisition", requisitionId, { from: req.status, to, reason });
  if (req.ownerId && req.ownerId !== ctx.userId) await notifyOwner(ctx, req, req.ownerId, "requisition_status_changed", { title: req.title, status: to, reason, by: ctx.name, href: `/app/requisitions/${requisitionId}` });
  revalidatePath(`/app/requisitions/${requisitionId}`);
  revalidatePath("/app/requisitions");
  back(requisitionId, "notice", { HOLD: "Put on hold.", CANCEL: "Cancelled.", REOPEN: "Reopened." }[action]);
}

/** T5.4: a fresh OPEN requisition with the same details (no candidates, no deadline, no job description). */
export async function duplicateRequisition(requisitionId: string): Promise<void> {
  const ctx = await requireCan("requisitions.manage");
  const req = await loadReq(ctx, requisitionId);
  if (!req) redirect("/app/requisitions");
  const owner = req.ownerId ? await ownerIfEligible(ctx, req.clientId, req.ownerId) : null;
  const copy = await db.$transaction(async (tx) => {
    const c = await tx.requisition.create({
      data: {
        consultancyId: ctx.consultancyId, clientId: req.clientId, createdById: ctx.userId, ownerId: owner?.id ?? null, duplicatedFromId: req.id,
        title: req.title, department: req.department, openings: req.openings, source: req.source === "PORTAL" ? "CONSULTANT" : req.source, location: req.location, experienceMin: req.experienceMin, experienceMax: req.experienceMax,
        skills: req.skills, budgetMin: req.budgetMin, budgetMax: req.budgetMax, noticeMaxDays: req.noticeMaxDays, priority: req.priority, notes: req.notes,
      },
    });
    await recordEvent(tx, c.id, "CREATED", ctx.userId, { data: { source: c.source, duplicatedFrom: req.title, duplicatedFromId: req.id } });
    if (owner) await recordEvent(tx, c.id, "ASSIGNED", ctx.userId, { data: { from: null, to: owner.name, toId: owner.id } });
    await recordEvent(tx, req.id, "DUPLICATED", ctx.userId, { data: { newId: c.id, newTitle: c.title } });
    return c;
  });
  await audit(ctx.consultancyId, ctx.userId, "requisition.duplicate", "Requisition", copy.id, { from: req.id });
  redirect(`/app/requisitions/${copy.id}?notice=${encodeURIComponent("Copied. Set the deadline and add candidates; nothing was carried over from the original except its details.")}`);
}

/** T5.6: keep the list's current filters and sort under a name, per person. Saving a name again replaces it. */
export async function saveView(form: FormData): Promise<void> {
  const ctx = await requireCan("requisitions.manage");
  const name = cleanViewName(String(form.get("name") ?? ""));
  // Re-parse and re-serialize, so only known filters are ever stored.
  const query = serializeListQuery(parseListQuery(Object.fromEntries(new URLSearchParams(String(form.get("query") ?? "")))));
  const go = (msg: string, kind: "error" | "notice", q = query): never => redirect(`/app/requisitions?${q ? `${q}&` : ""}${kind}=${encodeURIComponent(msg)}`);
  if (!name) return go("Give the view a name (at least 2 characters).", "error");
  const existing = await db.savedView.findUnique({ where: { userId_kind_name: { userId: ctx.userId, kind: "requisitions", name } } });
  if (!existing && (await db.savedView.count({ where: { userId: ctx.userId, kind: "requisitions" } })) >= MAX_VIEWS_PER_USER) return go(`You can keep ${MAX_VIEWS_PER_USER} saved views. Delete one first.`, "error");
  await db.savedView.upsert({ where: { userId_kind_name: { userId: ctx.userId, kind: "requisitions", name } }, create: { userId: ctx.userId, kind: "requisitions", name, query }, update: { query } });
  go(`Saved the view "${name}".`, "notice");
}

export async function deleteView(viewId: string): Promise<void> {
  const ctx = await requireCan("requisitions.manage");
  await db.savedView.deleteMany({ where: { id: viewId, userId: ctx.userId } });
  revalidatePath("/app/requisitions");
  redirect("/app/requisitions");
}

/** A link someone typed in. Only web addresses are kept: a "javascript:" link would run in whoever clicks it. */
const webUrl = z.string().trim().transform((v) => (v === "" ? null : v)).refine((v) => v === null || /^https?:\/\/[^\s]+$/i.test(v), "The resume link must start with http:// or https://").nullable().optional();

export async function submitProfile(requisitionId: string, form: FormData): Promise<void> {
  const ctx = await requireStaff();
  const req = await loadReq(ctx, requisitionId);
  if (!req) redirect("/app/requisitions");
  if (req.status !== "OPEN") redirect(`/app/requisitions/${requisitionId}?error=${encodeURIComponent(`This requisition is ${STATUS_LABEL[req.status].toLowerCase()}. Reopen it before adding candidates.`)}`);
  const parsed = z
    .object({ name: z.string().trim().min(2, "Enter the candidate's name"), phone: str, email: z.string().trim().email().or(z.literal("")).transform((v) => v || null).optional(), currentCompany: str, location: str, skills: str, education: str, employers: str, currentTitle: str, summary: str, workHistory: str, certifications: str, languages: str, experienceYears: num, currentCtc: num, expectedCtc: num, noticeDays: num, resumeUrl: webUrl, uploadId: str })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) redirect(`/app/requisitions/${requisitionId}?error=${encodeURIComponent(parsed.error.issues[0]?.message ?? "Check the profile details")}`);

  const { uploadId, skills, education, employers, currentTitle, summary, workHistory, certifications, languages, ...rest } = parsed.data;
  const input = {
    ...rest, skills: parseSkills(skills ?? ""), education: parseLines(education ?? "", 8), employers: parseLines(employers ?? "", 10),
    currentTitle: currentTitle ? currentTitle.slice(0, 100) : null, summary: summary ? summary.slice(0, 800) : null,
    workHistory: parseLines(workHistory ?? "", 20, 200), certifications: parseLines(certifications ?? "", 20, 140), languages: parseSkills(languages ?? "").slice(0, 12),
  };
  // The upload must be one of THIS consultancy's, for THIS requisition: a forged uploadId cannot attach someone else's file.
  const upload = uploadId ? await db.resumeUpload.findFirst({ where: { id: uploadId, consultancyId: ctx.consultancyId, requisitionId } }) : null;
  const res = await addProfile(req, ctx.plan, { ...input, resumeKey: upload?.key, resumeName: upload?.fileName, resumeSha256: upload?.sha256 }, ctx.userId);
  if (upload && res.ok) {
    await keepCorrections(ctx, upload, input);
    await db.resumeUpload.delete({ where: { id: upload.id } });
  }
  if (!res.ok) redirect(`/app/requisitions/${requisitionId}?error=${encodeURIComponent(res.error)}`);
  revalidatePath(`/app/requisitions/${requisitionId}`);
  redirect(`/app/requisitions/${requisitionId}${res.warning ? `?notice=${encodeURIComponent(res.warning)}` : ""}`);
}

/** T7.7: if the consultancy agreed, remember what the reader got wrong. Never names, phones or emails, never the resume text. */
async function keepCorrections(ctx: Ctx, upload: { extracted: Prisma.JsonValue; confidence: Prisma.JsonValue }, submitted: Record<string, unknown>): Promise<void> {
  try {
    const c = await db.consultancy.findUnique({ where: { id: ctx.consultancyId }, select: { keepCorrections: true } });
    if (!c?.keepCorrections) return;
    const diffs = diffCorrections((upload.extracted ?? {}) as Record<string, never>, submitted as Record<string, never>);
    if (diffs.length === 0) return;
    const version = Number(((upload.confidence ?? {}) as { readerVersion?: number }).readerVersion ?? 0);
    await db.resumeCorrection.createMany({ data: diffs.map((d) => ({ consultancyId: ctx.consultancyId, field: d.field, extracted: d.extracted, corrected: d.corrected, readerVersion: version })) });
  } catch (e) {
    console.error("[resume] could not keep corrections:", e instanceof Error ? e.message : e); // never block submitting the profile
  }
}

export async function changeStage(requisitionId: string, profileId: string, form: FormData): Promise<void> {
  const ctx = await requireStaff();
  const req = await loadReq(ctx, requisitionId);
  const to = String(form.get("to"));
  if (!req || !(STAGES as readonly string[]).includes(to)) return;
  const at = String(form.get("interviewAt") ?? "");
  if (to === "REJECTED" && String(form.get("comment") ?? "").trim().length < 3) redirect(`/app/requisitions/${requisitionId}?error=${encodeURIComponent("Write a short reason in the comment box before rejecting. The client can see it.")}`);
  if (to === "JOINED") {
    // Joined is a billing event (it creates the placement and the fee invoice), so it is recorded from the accepted offer, never by a stage button.
    const offer = await db.offer.findFirst({ where: { profileId, consultancyId: ctx.consultancyId }, orderBy: { createdAt: "desc" }, select: { status: true } });
    const msg = !offer ? "Joined is recorded from an accepted offer, so the joining date and the fee invoice are created. Make the offer on this page (under the candidate), send it, mark it accepted, then record the joining there."
      : offer.status !== "ACCEPTED" ? "This offer is not accepted yet. Once the candidate says yes, mark it accepted under the candidate on this page, then record the joining there."
      : "Record the joining under the candidate on this page ('Mark as joined' in the offer), so the joining date and the fee invoice are created.";
    redirect(`/app/requisitions/${requisitionId}?error=${encodeURIComponent(msg)}`);
  }
  const res = await moveProfile(profileId, to as Stage, { comment: String(form.get("comment") ?? "").trim() || null, actorId: ctx.userId, interviewAt: at ? parseIstDateTime(at) : null, consultancyId: ctx.consultancyId, plan: ctx.plan, clientId: req.clientId });
  if (!res.ok) redirect(`/app/requisitions/${requisitionId}?error=${encodeURIComponent(res.error ?? "Could not move profile")}`);
  revalidatePath(`/app/requisitions/${requisitionId}`);
}

export async function addJd(requisitionId: string, form: FormData): Promise<void> {
  const ctx = await requireStaff();
  const req = await loadReq(ctx, requisitionId);
  let text = String(form.get("text") ?? "").trim();
  const file = form.get("file");
  if (req && file instanceof File && file.size > 0) {
    const read = await readJdFile(Buffer.from(await file.arrayBuffer()), file.name);
    if (!read.ok) redirect(`/app/requisitions/${requisitionId}?error=${encodeURIComponent(read.error)}`);
    text = read.text;
  }
  if (!req || text.length < 20) redirect(`/app/requisitions/${requisitionId}?error=${encodeURIComponent("Paste the full JD text (at least 20 characters), or upload a PDF or Word file")}`);
  const { maskedCount } = await createJd(req, ctx.plan, text, ctx.name, ctx.userId);
  await audit(ctx.consultancyId, ctx.userId, "jd.create", "Requisition", req.id, { maskedCount });
  revalidatePath(`/app/requisitions/${requisitionId}`);
}

/** Consultant reviews the masked text (can edit it), approves, and gets a tracked link. */
export async function approveAndShare(requisitionId: string, jdId: string, form: FormData): Promise<void> {
  const ctx = await requireStaff();
  const req = await loadReq(ctx, requisitionId);
  const jd = req ? await db.jobDescription.findFirst({ where: { id: jdId, requisitionId } }) : null;
  if (!req || !jd) return;
  const days = Number(form.get("days") ?? 0);
  await db.jobDescription.update({ where: { id: jdId }, data: { maskedText: String(form.get("maskedText") ?? jd.maskedText), approved: true } });
  await createShareLink(jdId, ctx.userId, days > 0 ? Math.min(days, 365) : null);
  await audit(ctx.consultancyId, ctx.userId, "jd.share", "JobDescription", jdId);
  revalidatePath(`/app/requisitions/${requisitionId}`);
}

export async function revokeLink(requisitionId: string, linkId: string): Promise<void> {
  const ctx = await requireStaff();
  const req = await loadReq(ctx, requisitionId);
  if (!req) return;
  await db.shareLink.updateMany({ where: { id: linkId, jd: { requisitionId } }, data: { revokedAt: new Date() } });
  revalidatePath(`/app/requisitions/${requisitionId}`);
}

export type RegisterResult = { ok: true; note?: string; uploadId: string } | { ok: false; error: string };

/** T7.2 / T7.3: a file the browser put in storage. Read it and queue it for review. One file per call, so one failure never loses the rest. */
export async function registerUploadedResume(requisitionId: string, key: string, fileName: string): Promise<RegisterResult> {
  const ctx = await requireCan("requisitions.manage");
  const req = await loadReq(ctx, requisitionId);
  if (!req) return { ok: false, error: "That requisition was not found." };
  if (req.status !== "OPEN") return { ok: false, error: `This requisition is ${STATUS_LABEL[req.status].toLowerCase()}.` };
  const res = await registerUploaded(ctx, requisitionId, String(key), String(fileName).slice(0, 200));
  if (!res.ok) return res;
  const bits = [res.ocr ? "read from a scan" : res.scanned ? "looks like a scan: fill in by hand" : null, res.unsure ? `${res.unsure} field${res.unsure === 1 ? "" : "s"} to check` : null].filter(Boolean);
  return { ok: true, note: bits.join(", ") || undefined, uploadId: res.uploadId };
}

/** T7.5: read the stored file again with the current reader. */
export async function rereadResume(requisitionId: string, uploadId: string): Promise<void> {
  const ctx = await requireCan("requisitions.manage");
  const req = await loadReq(ctx, requisitionId);
  if (!req) redirect("/app/requisitions");
  const up = await db.resumeUpload.findFirst({ where: { id: uploadId, requisitionId, consultancyId: ctx.consultancyId }, select: { id: true } });
  if (!up) return back(requisitionId, "error", "That resume is no longer in the queue.");
  const res = await rereadUpload(ctx, uploadId);
  if (!res.ok) return back(requisitionId, "error", res.error);
  redirect(`/app/requisitions/${requisitionId}?upload=${uploadId}&notice=${encodeURIComponent("Read again. Check the fields marked below.")}`);
}

/** Drop a resume from the queue and delete its file. */
export async function discardResume(requisitionId: string, uploadId: string): Promise<void> {
  const ctx = await requireCan("requisitions.manage");
  const req = await loadReq(ctx, requisitionId);
  if (!req) redirect("/app/requisitions");
  const up = await db.resumeUpload.findFirst({ where: { id: uploadId, requisitionId, consultancyId: ctx.consultancyId } });
  if (up) {
    await db.resumeUpload.delete({ where: { id: up.id } });
    await getStore().delete(up.key).catch(() => undefined);
    await audit(ctx.consultancyId, ctx.userId, "resume.discard", "ResumeUpload", up.id);
  }
  revalidatePath(`/app/requisitions/${requisitionId}`);
  redirect(`/app/requisitions/${requisitionId}`);
}

/** T7.4: pull the chosen files from a connected client bucket into the review queue. */
export async function importFromClientStorage(requisitionId: string, connectionId: string, form: FormData): Promise<void> {
  const ctx = await requireCan("requisitions.manage");
  const req = await loadReq(ctx, requisitionId);
  if (!req) redirect("/app/requisitions");
  if (req.status !== "OPEN") return back(requisitionId, "error", `This requisition is ${STATUS_LABEL[req.status].toLowerCase()}.`);
  // The connection must be this consultancy's, and either open to every client or tied to this requisition's client.
  const conn = await db.storageConnection.findFirst({ where: { id: connectionId, consultancyId: ctx.consultancyId, OR: [{ clientId: null }, { clientId: req.clientId }] } });
  if (!conn) return back(requisitionId, "error", "That storage connection is not available for this client.");
  const keys = form.getAll("key").filter((k): k is string => typeof k === "string" && k.length > 0 && k.length <= 1024).slice(0, 10);
  if (keys.length === 0) return back(requisitionId, "error", "Tick at least one file.");
  let results;
  try {
    results = await importFromStorage(ctx, requisitionId, conn, keys);
  } catch (e) {
    return back(requisitionId, "error", e instanceof Error ? e.message : "Could not import from that storage.");
  }
  const ok = results.filter((r) => r.result.ok).length;
  const failed = results.filter((r) => !r.result.ok).map((r) => `${r.key.split("/").pop()}: ${(r.result as { error: string }).error}`);
  revalidatePath(`/app/requisitions/${requisitionId}`);
  back(requisitionId, ok ? "notice" : "error", `${ok} resume${ok === 1 ? "" : "s"} added to the review queue.${failed.length ? ` Not added: ${failed.join("; ")}` : ""}`.slice(0, 600));
}

/** T6.6: submit someone who is already in the candidate pool to this requisition. */
export async function addFromPool(requisitionId: string, candidateId: string, form?: FormData): Promise<void> {
  const ctx = await requireCan("requisitions.manage");
  const req = await loadReq(ctx, requisitionId);
  if (!req) redirect("/app/requisitions");
  if (req.status !== "OPEN") return back(requisitionId, "error", `This requisition is ${STATUS_LABEL[req.status].toLowerCase()}. Reopen it before adding candidates.`);
  const c = await db.candidate.findFirst({ where: { id: candidateId, consultancyId: ctx.consultancyId } });
  if (!c) return back(requisitionId, "error", "That candidate is not in your pool any more.");
  // Sharing someone with a client needs their consent on record. Without it the recruiter must say why, and the reason is kept in the audit log.
  const reason = String(form?.get("reason") ?? "").trim();
  if (!c.consentAt && reason.length < 5) return back(requisitionId, "error", `${c.name} has no consent record. Record their consent on their profile, or give a reason for submitting without it.`);
  const res = await addProfile(req, ctx.plan, { name: c.name, phone: c.phone, email: c.email, currentCompany: c.currentCompany, location: c.location, skills: c.skills, experienceYears: c.experienceYears === null ? null : Number(c.experienceYears), currentCtc: c.currentCtc, expectedCtc: c.expectedCtc, noticeDays: c.noticeDays, resumeKey: c.resumeKey, resumeName: c.resumeName, resumeSha256: c.resumeSha256 }, ctx.userId, { candidateId: c.id });
  if (!res.ok) return back(requisitionId, "error", res.error);
  await audit(ctx.consultancyId, ctx.userId, "candidate.submit_from_pool", "Candidate", c.id, { requisitionId, ...(c.consentAt ? {} : { withoutConsent: true, reason: reason.slice(0, 200) }) });
  revalidatePath(`/app/requisitions/${requisitionId}`);
  back(requisitionId, "notice", res.warning ? `${c.name} was added. ${res.warning}` : `${c.name} was added from the pool and shows to the client now.`);
}

/** T9.8: a comment on a candidate. Ticked "internal", only staff ever see it; otherwise the client sees it in the portal. */
export async function addStaffComment(requisitionId: string, profileId: string, form: FormData): Promise<void> {
  const ctx = await requireCan("requisitions.manage");
  const req = await loadReq(ctx, requisitionId);
  if (!req) redirect("/app/requisitions");
  const body = checkThreadComment(String(form.get("body") ?? ""));
  if (!body.ok) return back(requisitionId, "error", body.error);
  const res = await addProfileComment({ consultancyId: ctx.consultancyId, plan: ctx.plan, profileId, requisitionId, side: "STAFF", internal: form.get("internal") === "yes", authorId: ctx.userId, authorName: ctx.name, body: body.value });
  if (!res.ok) return back(requisitionId, "error", res.error);
  revalidatePath(`/app/requisitions/${requisitionId}`);
  redirect(`/app/requisitions/${requisitionId}`);
}
