"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireAdmin, requireCan } from "@/lib/auth/context";
import { audit } from "@/lib/audit";
import { checkConsent, keysOf, parseCandidateForm, parseTags } from "@/lib/candidate/fields";
import { MAX_IMPORT_BYTES, MAX_IMPORT_COLUMNS, MAX_IMPORT_ROWS, parseCsv } from "@/lib/candidate/csv";
import { readXlsx } from "@/lib/candidate/xlsx";
import { checkMapping, mappingFromForm } from "@/lib/candidate/import";
import { MAX_VIEWS_PER_USER, cleanViewName } from "@/lib/requisition/list";
import { parseSearch, serializeSearch } from "@/lib/candidate/search";
import { findCandidateByKeys, mergeCandidates, resolveCandidateForProfile, runImport } from "@/lib/services/candidate";
import { eraseCandidateFiles, registerUploaded, rereadUpload } from "@/lib/services/resume-intake";
import { parseLines } from "@/lib/resume/sections";
import { parseSkills } from "@/lib/requisition/rules";
import { getStore } from "@/lib/storage";

const here = (id: string, kind: "error" | "notice", msg: string): never => redirect(`/app/candidates/${id}?${kind}=${encodeURIComponent(msg)}`);

async function load(consultancyId: string, id: string) {
  return db.candidate.findFirst({ where: { id, consultancyId } });
}

/** T6.1: add someone by hand. If the phone or email is already in the pool, go to that record instead of making a second one. */
export async function createCandidate(form: FormData): Promise<void> {
  const ctx = await requireCan("candidates.manage");
  const fail = (msg: string): never => redirect(`/app/candidates/new?error=${encodeURIComponent(msg)}`);
  const parsed = parseCandidateForm(Object.fromEntries(form));
  if (!parsed.ok) return fail(parsed.error);
  const dupe = await findCandidateByKeys(db, ctx.consultancyId, parsed.value.phone, parsed.value.email);
  if (dupe) return here(dupe.id, "notice", "This person was already in the pool (same phone or email), so no second record was made.");
  const c = await db.candidate.create({ data: { ...parsed.value, ...keysOf(parsed.value), consultancyId: ctx.consultancyId, source: "MANUAL", createdById: ctx.userId } });
  await audit(ctx.consultancyId, ctx.userId, "candidate.create", "Candidate", c.id);
  redirect(`/app/candidates/${c.id}`);
}

export async function updateCandidate(id: string, form: FormData): Promise<void> {
  const ctx = await requireCan("candidates.manage");
  const c = await load(ctx.consultancyId, id);
  if (!c) redirect("/app/candidates");
  const parsed = parseCandidateForm(Object.fromEntries(form));
  if (!parsed.ok) return here(id, "error", parsed.error);
  const other = await findCandidateByKeys(db, ctx.consultancyId, parsed.value.phone, parsed.value.email);
  if (other && other.id !== id) return here(id, "error", `${other.name} already has that phone number or email. If it is the same person, merge the two records instead.`);
  await db.candidate.update({ where: { id }, data: { ...parsed.value, ...keysOf(parsed.value) } });
  await audit(ctx.consultancyId, ctx.userId, "candidate.update", "Candidate", id);
  revalidatePath(`/app/candidates/${id}`);
  here(id, "notice", "Saved.");
}

export async function setTags(id: string, form: FormData): Promise<void> {
  const ctx = await requireCan("candidates.manage");
  if (!(await load(ctx.consultancyId, id))) redirect("/app/candidates");
  await db.candidate.update({ where: { id }, data: { tags: parseTags(String(form.get("tags") ?? "")) } });
  revalidatePath(`/app/candidates/${id}`);
  here(id, "notice", "Tags saved.");
}

export async function addNote(id: string, form: FormData): Promise<void> {
  const ctx = await requireCan("candidates.manage");
  if (!(await load(ctx.consultancyId, id))) redirect("/app/candidates");
  const body = String(form.get("body") ?? "").trim().slice(0, 2000);
  if (body.length < 2) return here(id, "error", "Write the note first.");
  await db.candidateNote.create({ data: { candidateId: id, authorId: ctx.userId, body } });
  revalidatePath(`/app/candidates/${id}`);
  redirect(`/app/candidates/${id}`);
}

/** T6.8: when and how the person agreed to us holding their details. */
export async function recordConsent(id: string, form: FormData): Promise<void> {
  const ctx = await requireCan("candidates.manage");
  if (!(await load(ctx.consultancyId, id))) redirect("/app/candidates");
  const consent = checkConsent(Object.fromEntries(form), new Date());
  if (!consent.ok) return here(id, "error", consent.error);
  await db.candidate.update({ where: { id }, data: { consentMethod: consent.value.method, consentAt: consent.value.at, consentNote: consent.value.note, consentById: ctx.userId } });
  await audit(ctx.consultancyId, ctx.userId, "candidate.consent", "Candidate", id, { method: consent.value.method });
  revalidatePath(`/app/candidates/${id}`);
  here(id, "notice", "Consent recorded.");
}

/** T6.9: block or unblock submitting this person. A reason is required to block, so the next person knows why. */
export async function setDoNotSubmit(id: string, on: boolean, form: FormData): Promise<void> {
  const ctx = await requireCan("candidates.manage");
  if (!(await load(ctx.consultancyId, id))) redirect("/app/candidates");
  const reason = String(form.get("reason") ?? "").trim().slice(0, 300);
  if (on && reason.length < 3) return here(id, "error", "Give a reason (for example blacklisted, or already placed at a client).");
  await db.candidate.update({ where: { id }, data: on ? { doNotSubmit: true, doNotSubmitReason: reason, doNotSubmitAt: new Date(), doNotSubmitById: ctx.userId } : { doNotSubmit: false, doNotSubmitReason: null, doNotSubmitAt: null, doNotSubmitById: null } });
  if (!on && reason) await db.candidateNote.create({ data: { candidateId: id, authorId: ctx.userId, body: `Do-not-submit flag removed: ${reason}` } });
  await audit(ctx.consultancyId, ctx.userId, on ? "candidate.do_not_submit" : "candidate.allow_submit", "Candidate", id, { reason });
  revalidatePath(`/app/candidates/${id}`);
  here(id, "notice", on ? "Marked do-not-submit. They can no longer be added to a requisition." : "The flag was removed.");
}

/** T6.5: fold `sourceId` into `targetId`. */
export async function mergeRecords(targetId: string, sourceId: string): Promise<void> {
  const ctx = await requireCan("candidates.manage");
  const res = await mergeCandidates(ctx, targetId, sourceId);
  if (!res.ok) redirect(`/app/candidates/duplicates?error=${encodeURIComponent(res.error)}`);
  revalidatePath("/app/candidates");
  redirect(`/app/candidates/${targetId}?notice=${encodeURIComponent("Merged. Both histories are on this record now.")}`);
}

// ---- Saved searches (T6.3): a SavedView of kind "candidates" ----------------------------------------------------

export async function saveSearch(form: FormData): Promise<void> {
  const ctx = await requireCan("candidates.manage");
  const name = cleanViewName(String(form.get("name") ?? ""));
  const query = serializeSearch(parseSearch(Object.fromEntries(new URLSearchParams(String(form.get("query") ?? "")))));
  const go = (kind: "error" | "notice", msg: string): never => redirect(`/app/candidates?${query ? `${query}&` : ""}${kind}=${encodeURIComponent(msg)}`);
  if (!name) return go("error", "Give the search a name (at least 2 characters).");
  const key = { userId_kind_name: { userId: ctx.userId, kind: "candidates", name } };
  if (!(await db.savedView.findUnique({ where: key })) && (await db.savedView.count({ where: { userId: ctx.userId, kind: "candidates" } })) >= MAX_VIEWS_PER_USER) return go("error", `You can keep ${MAX_VIEWS_PER_USER} saved searches. Delete one first.`);
  await db.savedView.upsert({ where: key, create: { userId: ctx.userId, kind: "candidates", name, query }, update: { query } });
  go("notice", `Saved the search "${name}".`);
}

export async function deleteSearch(viewId: string): Promise<void> {
  const ctx = await requireCan("candidates.manage");
  await db.savedView.deleteMany({ where: { id: viewId, userId: ctx.userId, kind: "candidates" } });
  redirect("/app/candidates");
}

// ---- Import (T6.7) ------------------------------------------------------------------------------------------

/** Step 1: read the file (CSV or Excel) and keep its rows until the columns are matched. */
export async function uploadImport(form: FormData): Promise<void> {
  const ctx = await requireCan("candidates.manage");
  const fail = (msg: string): never => redirect(`/app/candidates/import?error=${encodeURIComponent(msg)}`);
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return fail("Choose a CSV or Excel (.xlsx) file.");
  if (file.size > MAX_IMPORT_BYTES) return fail("The file is over 2 MB. Split it into smaller files.");
  const buf = Buffer.from(await file.arrayBuffer());
  if (/\.xls$/i.test(file.name)) return fail("Old .xls files cannot be read. In Excel, choose Save As and pick .xlsx or CSV.");
  const isXlsx = buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b; // "PK": a zip, which is what .xlsx is
  let sheet: string[][];
  try {
    sheet = isXlsx ? readXlsx(buf) : parseCsv(buf.toString("utf8"));
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Could not read that file.");
  }
  if (sheet.length < 2) return fail("The file needs a header row and at least one candidate.");
  if (sheet.length - 1 > MAX_IMPORT_ROWS) return fail(`The file has more than ${MAX_IMPORT_ROWS} rows. Split it and import each part.`);
  const width = Math.max(...sheet.map((r) => r.length));
  if (width > MAX_IMPORT_COLUMNS) return fail(`The file has more than ${MAX_IMPORT_COLUMNS} columns.`);
  const pad = (r: string[]) => Array.from({ length: width }, (_, i) => (r[i] ?? "").slice(0, 500));
  const imp = await db.candidateImport.create({ data: { consultancyId: ctx.consultancyId, createdById: ctx.userId, fileName: file.name.slice(0, 120), headers: pad(sheet[0]!), rows: sheet.slice(1).map(pad) } });
  redirect(`/app/candidates/import/${imp.id}`);
}

/** Step 2: the person has matched the columns and confirmed consent; create the candidates. */
export async function confirmImport(importId: string, form: FormData): Promise<void> {
  const ctx = await requireCan("candidates.manage");
  const back = (msg: string): never => redirect(`/app/candidates/import/${importId}?error=${encodeURIComponent(msg)}`);
  const imp = await db.candidateImport.findFirst({ where: { id: importId, consultancyId: ctx.consultancyId } });
  if (!imp) redirect("/app/candidates/import");
  const raw = Object.fromEntries(form);
  const mapping = mappingFromForm(raw, (imp.headers as string[]).length);
  const problem = checkMapping(mapping);
  if (problem) return back(problem);
  if (raw.attest !== "yes") return back("Tick the box to confirm these candidates have agreed to us holding their details.");
  const consent = checkConsent(raw, new Date());
  if (!consent.ok) return back(consent.error);
  const res = await runImport(ctx, importId, mapping, consent.value);
  if (!res.ok) return back(res.error);
  revalidatePath("/app/candidates");
  redirect(`/app/candidates/import/${importId}`);
}

/** T7.8: delete the original resume files of a candidate who asked for it. Admins only; the candidate's details are kept. */
export async function deleteCandidateFiles(id: string, form: FormData): Promise<void> {
  const ctx = await requireAdmin();
  if (form.get("confirm") !== "yes") return here(id, "error", "Tick the box to confirm. Deleted files cannot be brought back.");
  const res = await eraseCandidateFiles(ctx, id);
  revalidatePath(`/app/candidates/${id}`);
  if (!res.ok) return here(id, "error", res.error);
  here(id, "notice", `Deleted ${res.deleted} resume file${res.deleted === 1 ? "" : "s"}.`);
}

// ---- Resumes uploaded from the Candidates tab (T39) ----------------------------------------------------------------
// The same reading as on a requisition, but the result is a person in the pool, not a profile for a client.

const POOL_PAGE = "/app/candidates/resumes";
export type PoolRegisterResult = { ok: true; note?: string; uploadId: string } | { ok: false; error: string };

/** A file the browser put in storage. Read it and queue it for review. One file per call, so one failure never loses the rest. */
export async function registerPoolResume(key: string, fileName: string): Promise<PoolRegisterResult> {
  const ctx = await requireCan("candidates.manage");
  const res = await registerUploaded(ctx, null, String(key), String(fileName).slice(0, 200));
  if (!res.ok) return res;
  const bits = [res.ocr ? "read from a scan" : res.scanned ? "looks like a scan: fill in by hand" : null, res.unsure ? `${res.unsure} field${res.unsure === 1 ? "" : "s"} to check` : null].filter(Boolean);
  return { ok: true, note: bits.join(", ") || undefined, uploadId: res.uploadId };
}

const poolUpload = (consultancyId: string, id: string) => db.resumeUpload.findFirst({ where: { id, consultancyId, requisitionId: null } });

/** The reviewed details become a person in the pool (or update the one already there, matched by phone or email), with the resume file attached. */
export async function savePoolResume(uploadId: string, form: FormData): Promise<void> {
  const ctx = await requireCan("candidates.manage");
  const back = (kind: "error" | "notice", msg: string): never => redirect(`${POOL_PAGE}?upload=${uploadId}&${kind}=${encodeURIComponent(msg)}`);
  const up = await poolUpload(ctx.consultancyId, uploadId);
  if (!up) return redirect(`${POOL_PAGE}?error=${encodeURIComponent("That resume is no longer in the queue.")}`);
  const raw = Object.fromEntries(form);
  const parsed = parseCandidateForm(raw);
  if (!parsed.ok) return back("error", parsed.error);
  const text = (k: string): string => (typeof raw[k] === "string" ? (raw[k] as string) : "");
  const extra = {
    education: parseLines(text("education"), 8), employers: parseLines(text("employers"), 10),
    currentTitle: text("currentTitle").trim().slice(0, 100) || null, summary: text("summary").trim().slice(0, 800) || null,
    workHistory: parseLines(text("workHistory"), 20, 200), certifications: parseLines(text("certifications"), 20, 140), languages: parseSkills(text("languages")).slice(0, 12),
  };
  const out = await db.$transaction(async (tx) => {
    const r = await resolveCandidateForProfile(tx, ctx.consultancyId, { ...parsed.value, ...extra }, ctx.userId, undefined, { fromPool: true });
    if (!r.ok) return r;
    const before = await tx.candidate.findUnique({ where: { id: r.candidateId }, select: { resumeKey: true } });
    await tx.candidate.update({ where: { id: r.candidateId }, data: { resumeKey: up.key, resumeName: up.fileName, resumeSha256: up.sha256, filesDeletedAt: null } });
    await tx.resumeUpload.delete({ where: { id: up.id } });
    return { ...r, oldKey: before?.resumeKey && before.resumeKey !== up.key ? before.resumeKey : null };
  });
  if (!out.ok) return back("error", out.error);
  // A newer resume replaces the older file on the record. Profiles already submitted keep their own copy of that file's key, so it is only removed when nothing else points at it.
  if (out.oldKey && !(await db.profile.findFirst({ where: { resumeKey: out.oldKey }, select: { id: true } }))) await getStore().delete(out.oldKey).catch(() => undefined);
  await audit(ctx.consultancyId, ctx.userId, out.created ? "candidate.create" : "candidate.resume_added", "Candidate", out.candidateId, { via: "resume" });
  revalidatePath("/app/candidates");
  redirect(`/app/candidates/${out.candidateId}?notice=${encodeURIComponent(out.created ? "Added to the pool with the resume attached. Record their consent below." : "This person was already in the pool (same phone or email). Their record was brought up to date and the resume attached.")}`);
}

/** Read the stored file again with the current reader. */
export async function rereadPoolResume(uploadId: string): Promise<void> {
  const ctx = await requireCan("candidates.manage");
  if (!(await poolUpload(ctx.consultancyId, uploadId))) redirect(`${POOL_PAGE}?error=${encodeURIComponent("That resume is no longer in the queue.")}`);
  const res = await rereadUpload(ctx, uploadId);
  if (!res.ok) redirect(`${POOL_PAGE}?upload=${uploadId}&error=${encodeURIComponent(res.error)}`);
  redirect(`${POOL_PAGE}?upload=${uploadId}&notice=${encodeURIComponent("Read again. Check the fields below.")}`);
}

/** Drop a resume from the queue and delete its file. */
export async function discardPoolResume(uploadId: string): Promise<void> {
  const ctx = await requireCan("candidates.manage");
  const up = await poolUpload(ctx.consultancyId, uploadId);
  if (up) {
    await db.resumeUpload.delete({ where: { id: up.id } });
    await getStore().delete(up.key).catch(() => undefined);
    await audit(ctx.consultancyId, ctx.userId, "resume.discard", "ResumeUpload", up.id);
  }
  revalidatePath(POOL_PAGE);
  redirect(POOL_PAGE);
}
