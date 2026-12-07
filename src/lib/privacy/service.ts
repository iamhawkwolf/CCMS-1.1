// Privacy, database side (T28): consent register, erase and export a person, retention clean-up, the access log, and the AI guard.
// Everything that takes a Ctx stays inside the signed-in admin's consultancy and client scope; the retention job passes a system actor.
import { Prisma, type PrismaClient } from "@prisma/client";
import { clientScope, type Ctx } from "@/lib/auth/context";
import { decryptSecret } from "@/lib/crypto/secret";
import { getStore, type FileStore } from "@/lib/storage";
import {
  ACCESS_KEYS, ERASED_NAME, RETENTION, assertExternalAiAllowed, checkEraseReason, checkRetention, effectiveRules, isPurpose, isStorageMode, lastFour, maskLabel, phoneDigits, retentionCutoff, retentionType,
  CONSENT_TEXT_VERSION, type ConsentPurpose, type StorageMode, type SubjectKind,
} from "./rules";

type Db = PrismaClient;
type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/** Who is acting: a signed-in admin, or the retention job (no user, whole consultancy). */
export interface Actor { consultancyId: string; userId: string | null; ctx: Ctx | null }
const actorOf = (ctx: Ctx): Actor => ({ consultancyId: ctx.consultancyId, userId: ctx.userId, ctx });

const profileWhere = (a: Actor, id: string): Prisma.ProfileWhereInput => ({ id, requisition: { client: a.ctx ? clientScope(a.ctx) : { consultancyId: a.consultancyId } } });
const employeeWhere = (a: Actor, id: string): Prisma.EmployeeWhereInput => ({ id, client: a.ctx ? clientScope(a.ctx) : { consultancyId: a.consultancyId } });

// ---- consent (T28.2) -------------------------------------------------------------------------------------------------------------

export interface ConsentInput { consultancyId: string; kind: SubjectKind; subjectId: string | null; label: string; purpose: ConsentPurpose; source: "upload_link" | "portal" | "staff_recorded"; recordedById?: string | null }

/** Notes that someone agreed. The same person agreeing to the same wording for the same purpose again is not a new row. */
export async function recordConsent(db: Db, i: ConsentInput, now = new Date()): Promise<boolean> {
  const existing = i.subjectId ? await db.consentRecord.findFirst({ where: { consultancyId: i.consultancyId, subjectKind: i.kind, subjectId: i.subjectId, purpose: i.purpose, textVersion: CONSENT_TEXT_VERSION, withdrawnAt: null }, select: { id: true } }) : null;
  if (existing) return false;
  await db.consentRecord.create({ data: { consultancyId: i.consultancyId, subjectKind: i.kind, subjectId: i.subjectId, subjectLabel: i.label.slice(0, 120), purpose: i.purpose, textVersion: CONSENT_TEXT_VERSION, source: i.source, givenAt: now, recordedById: i.recordedById ?? null } });
  return true;
}

export async function withdrawConsent(db: Db, ctx: Ctx, id: string, now = new Date()): Promise<boolean> {
  const r = await db.consentRecord.updateMany({ where: { id, consultancyId: ctx.consultancyId, withdrawnAt: null }, data: { withdrawnAt: now } });
  return r.count > 0;
}

export async function consentRegister(db: Db, ctx: Ctx, o: { q?: string; kind?: string; take?: number } = {}) {
  const take = Math.min(o.take ?? 100, 300);
  return db.consentRecord.findMany({
    where: { consultancyId: ctx.consultancyId, ...(o.kind ? { subjectKind: o.kind } : {}), ...(o.q ? { subjectLabel: { contains: o.q, mode: "insensitive" } } : {}) },
    orderBy: { givenAt: "desc" }, take,
  });
}

export { isPurpose };

// ---- finding a person -------------------------------------------------------------------------------------------------------------

export interface Person { kind: "CANDIDATE" | "EMPLOYEE"; id: string; name: string; detail: string }

/** Matches on name, email or phone, within the clients this admin can see. */
export async function findPeople(db: Db, ctx: Ctx, q: string): Promise<Person[]> {
  const term = q.trim();
  if (term.length < 3) return [];
  const digits = phoneDigits(term);
  const [profiles, emps] = await Promise.all([
    db.profile.findMany({
      where: { requisition: { client: clientScope(ctx) }, OR: [{ name: { contains: term, mode: "insensitive" } }, { emailKey: { contains: term.toLowerCase() } }, ...(digits.length >= 5 ? [{ phoneKey: { contains: digits } }] : [])] },
      select: { id: true, name: true, email: true, requisition: { select: { title: true, client: { select: { name: true } } } } }, take: 15,
    }),
    db.employee.findMany({
      where: { client: clientScope(ctx), OR: [{ name: { contains: term, mode: "insensitive" } }, { email: { contains: term, mode: "insensitive" } }, ...(digits.length >= 5 ? [{ phone: { contains: digits } }] : [])] },
      select: { id: true, name: true, email: true, client: { select: { name: true } } }, take: 15,
    }),
  ]);
  return [
    ...profiles.map((p): Person => ({ kind: "CANDIDATE", id: p.id, name: p.name, detail: `Candidate for ${p.requisition.title} at ${p.requisition.client.name}${p.email ? `, ${p.email}` : ""}` })),
    ...emps.map((e): Person => ({ kind: "EMPLOYEE", id: e.id, name: e.name, detail: `Employee of ${e.client.name}${e.email ? `, ${e.email}` : ""}` })),
  ];
}

// ---- export (T28.5) ---------------------------------------------------------------------------------------------------------------

const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);

function secretTail(stored: string | null): string | null {
  if (!stored) return null;
  try { return lastFour(decryptSecret(stored)); } catch { return "stored (key missing)"; }
}

/** Everything held about one person, as a plain object that can be saved as JSON and handed over. ID numbers show only their last four characters. */
export async function exportPerson(db: Db, ctx: Ctx, kind: "CANDIDATE" | "EMPLOYEE", id: string, now = new Date()): Promise<Result<{ data: Record<string, unknown>; fileName: string; label: string }>> {
  const a = actorOf(ctx);
  if (kind === "CANDIDATE") {
    const p = await db.profile.findFirst({ where: profileWhere(a, id), include: { events: { orderBy: { at: "asc" } }, interviews: true, requisition: { select: { title: true, client: { select: { name: true } } } } } });
    if (!p) return { ok: false, error: "Not found" };
    const consents = await db.consentRecord.findMany({ where: { consultancyId: a.consultancyId, subjectKind: "CANDIDATE", subjectId: id } });
    const data = {
      exportedAt: now.toISOString(), kind: "candidate",
      details: { name: p.name, email: p.email, phone: p.phone, currentCompany: p.currentCompany, experienceYears: p.experienceYears?.toString() ?? null, currentCtc: p.currentCtc, expectedCtc: p.expectedCtc, noticeDays: p.noticeDays },
      appliedFor: { role: p.requisition.title, company: p.requisition.client.name, submittedAt: iso(p.submittedAt), stage: p.stage },
      resumeFile: p.resumeKey ? { name: p.resumeName, note: "The original file is held in storage and can be supplied separately." } : null,
      history: p.events.map((e) => ({ at: iso(e.at), from: e.fromStage, to: e.toStage, comment: e.comment })),
      interviews: p.interviews.map((v) => ({ at: iso(v.scheduledAt), mode: v.mode, location: v.location, feedback: v.feedback })),
      consents: consents.map((c) => ({ purpose: c.purpose, given: iso(c.givenAt), withdrawn: iso(c.withdrawnAt), wording: c.textVersion })),
    };
    return { ok: true, data, label: p.name, fileName: `candidate-data-${id.slice(-6)}.json` };
  }
  const e = await db.employee.findFirst({ where: employeeWhere(a, id), include: { client: { select: { name: true } }, jobHistory: { orderBy: { effectiveFrom: "asc" } }, notes: true, leaveRequests: { select: { fromDate: true, toDate: true, status: true, reason: true } }, vaultDocs: { where: { deletedAt: null }, select: { title: true, category: true, createdAt: true } }, exits: { select: { kind: true, state: true, lastWorkingOn: true } } } });
  if (!e) return { ok: false, error: "Not found" };
  const consents = await db.consentRecord.findMany({ where: { consultancyId: a.consultancyId, subjectKind: "EMPLOYEE", subjectId: id } });
  const data = {
    exportedAt: now.toISOString(), kind: "employee", employer: e.client.name,
    details: { name: e.name, empCode: e.empCode, email: e.email, phone: e.phone, address: e.address, dateOfBirth: iso(e.dateOfBirth), gender: e.gender, designation: e.designation, department: e.department, location: e.location, joinedOn: iso(e.joinedOn), exitedOn: iso(e.exitedOn), emergencyContact: e.emergencyName ? { name: e.emergencyName, phone: e.emergencyPhone } : null, annualCtc: e.annualCtc },
    identity: { pan: secretTail(e.panEnc), aadhaar: secretTail(e.aadhaarEnc), bankAccount: secretTail(e.bankAccountEnc), bankIfsc: e.bankIfsc, bankName: e.bankName, uan: e.uan, esiNo: e.esiNo },
    jobHistory: e.jobHistory.map((j) => ({ from: iso(j.effectiveFrom), designation: j.designation, department: j.department, annualCtc: j.annualCtc, note: j.note })),
    notes: e.notes.map((n) => ({ at: iso(n.createdAt), text: n.body })),
    leave: e.leaveRequests.map((l) => ({ from: iso(l.fromDate), to: iso(l.toDate), status: l.status, reason: l.reason })),
    documents: e.vaultDocs.map((d) => ({ title: d.title, category: d.category, added: iso(d.createdAt), note: "The files can be supplied separately." })),
    exit: e.exits.map((x) => ({ kind: x.kind, state: x.state, lastWorkingDay: iso(x.lastWorkingOn) })),
    consents: consents.map((c) => ({ purpose: c.purpose, given: iso(c.givenAt), withdrawn: iso(c.withdrawnAt), wording: c.textVersion })),
  };
  return { ok: true, data, label: e.name, fileName: `employee-data-${id.slice(-6)}.json` };
}

// ---- erase (T28.4) ----------------------------------------------------------------------------------------------------------------

export interface EraseCounts { files: number; records: number; messages: number }

async function removeFiles(keys: Array<string | null | undefined>, store: FileStore): Promise<number | null> {
  const list = [...new Set(keys.filter((k): k is string => !!k))];
  try { for (const k of list) await store.delete(k); } catch { return null; }
  return list.length;
}

/** Messages already sent to this person's address or number, and the unsent ones, are removed. Opt-outs are kept: they protect the person. */
async function removeMessages(db: Db, consultancyId: string, email: string | null, phone: string | null): Promise<number> {
  const tos: string[] = [];
  if (email) tos.push(email.toLowerCase(), email);
  const d = phoneDigits(phone);
  if (d) tos.push(d, d.length === 10 ? `91${d}` : d, d.slice(-10));
  if (!tos.length) return 0;
  const [n, e] = await Promise.all([
    db.notification.deleteMany({ where: { consultancyId, channel: { in: ["EMAIL", "WHATSAPP"] }, to: { in: [...new Set(tos)] } } }),
    email ? db.emailLog.deleteMany({ where: { consultancyId, to: { in: [email.toLowerCase(), email] } } }) : Promise.resolve({ count: 0 }),
  ]);
  return n.count + e.count;
}

async function logRequest(db: Db, a: Actor, kind: "ERASE" | "EXPORT" | "RETENTION", subjectKind: string, ref: string, label: string, reason: string | null, result: object): Promise<void> {
  await db.privacyRequest.create({ data: { consultancyId: a.consultancyId, kind, subjectKind, subjectRef: ref, maskedLabel: maskLabel(label), reason, requestedById: a.userId, result: result as Prisma.InputJsonValue } });
}

/** Deletes a candidate completely: the profile and its history, the resume file, messages sent to them and their consent records. Leaves one log entry. */
async function eraseCandidateCore(db: Db, a: Actor, id: string, reason: string, kind: "ERASE" | "RETENTION", store: FileStore): Promise<Result<{ counts: EraseCounts }>> {
  const p = await db.profile.findFirst({ where: profileWhere(a, id), select: { id: true, name: true, email: true, phone: true, resumeKey: true, employee: { select: { id: true } } } });
  if (!p) return { ok: false, error: "Not found" };
  if (p.employee) return { ok: false, error: "This candidate joined as an employee. Erase the employee record first; that removes the candidate profile too." };
  const files = await removeFiles([p.resumeKey], store);
  if (files === null) return { ok: false, error: "A file could not be removed from storage, so nothing was erased. Try again in a moment." };
  const messages = await removeMessages(db, a.consultancyId, p.email, p.phone);
  const [, consents] = await db.$transaction([db.profile.delete({ where: { id } }), db.consentRecord.deleteMany({ where: { consultancyId: a.consultancyId, subjectKind: "CANDIDATE", subjectId: id } })]);
  const counts = { files, records: 1 + consents.count, messages };
  await logRequest(db, a, kind, "CANDIDATE", id, p.name, reason, counts);
  return { ok: true, counts };
}

/** Removes an employee's personal details, documents and files, and keeps the dates and pay history that statutory records depend on. */
async function anonymiseEmployeeCore(db: Db, a: Actor, id: string, reason: string, kind: "ERASE" | "RETENTION", store: FileStore): Promise<Result<{ counts: EraseCounts }>> {
  const e = await db.employee.findFirst({ where: employeeWhere(a, id), select: { id: true, name: true, email: true, phone: true, status: true, profileId: true, vaultDocs: { select: { id: true, versions: { select: { fileKey: true } } } } } });
  if (!e) return { ok: false, error: "Not found" };
  const files = await removeFiles(e.vaultDocs.flatMap((d) => d.versions.map((v) => v.fileKey)), store);
  if (files === null) return { ok: false, error: "A file could not be removed from storage, so nothing was erased. Try again in a moment." };
  const messages = await removeMessages(db, a.consultancyId, e.email, e.phone);
  const docIds = e.vaultDocs.map((d) => d.id);
  const now = new Date();
  const [docs, notes, reqs, bgv, links, consents] = await db.$transaction([
    db.vaultDoc.deleteMany({ where: { id: { in: docIds } } }),
    db.employeeNote.deleteMany({ where: { employeeId: id } }),
    db.docRequest.deleteMany({ where: { employeeId: id } }),
    db.bgvCheck.deleteMany({ where: { employeeId: id } }),
    db.leaveLink.deleteMany({ where: { employeeId: id } }),
    db.consentRecord.deleteMany({ where: { consultancyId: a.consultancyId, subjectKind: "EMPLOYEE", subjectId: id } }),
    db.employee.update({ where: { id }, data: { name: ERASED_NAME, email: null, phone: null, address: null, dateOfBirth: null, gender: null, emergencyName: null, emergencyPhone: null, panEnc: null, aadhaarEnc: null, bankAccountEnc: null, bankIfsc: null, bankName: null, uan: null, esiNo: null, archivedAt: now, ...(e.status === "EXITED" ? {} : { status: "EXITED" as const, exitedOn: now }) } }),
    db.employeeJob.updateMany({ where: { employeeId: id }, data: { note: null } }),
    db.leaveRequest.updateMany({ where: { employeeId: id }, data: { reason: null, decisionNote: null } }),
    db.exitCase.updateMany({ where: { employeeId: id }, data: { reason: "Erased on request", reasonCategory: null, interview: Prisma.DbNull } }),
  ]);
  let records = docs.count + notes.count + reqs.count + bgv.count + links.count + consents.count + 1;
  if (e.profileId) {
    // The same person's candidate profile is part of the same request.
    const cand = await eraseCandidateCore(db, a, e.profileId, reason, kind, store).catch(() => null);
    if (cand?.ok) records += cand.counts.records;
  }
  const counts = { files, records, messages };
  await logRequest(db, a, kind, "EMPLOYEE", id, e.name, reason, counts);
  return { ok: true, counts };
}

/** A person asked to be erased. Admin only (the screen checks `privacy.manage`). Returns what was removed. */
export async function erasePerson(db: Db, ctx: Ctx, kind: "CANDIDATE" | "EMPLOYEE", id: string, reason: string, store: FileStore = getStore()): Promise<Result<{ counts: EraseCounts }>> {
  const bad = checkEraseReason(reason);
  if (bad) return { ok: false, error: bad };
  const a = actorOf(ctx);
  return kind === "CANDIDATE" ? eraseCandidateCore(db, a, id, reason.trim(), "ERASE", store) : anonymiseEmployeeCore(db, a, id, reason.trim(), "ERASE", store);
}

export async function requestLog(db: Db, ctx: Ctx, take = 100) {
  return db.privacyRequest.findMany({ where: { consultancyId: ctx.consultancyId }, orderBy: { doneAt: "desc" }, take });
}

export async function logExport(db: Db, ctx: Ctx, kind: string, id: string, label: string): Promise<void> {
  await logRequest(db, actorOf(ctx), "EXPORT", kind, id, label, null, {});
}

// ---- retention (T28.3) ------------------------------------------------------------------------------------------------------------

export async function retentionRules(db: Db, ctx: Ctx) {
  return effectiveRules(await db.retentionRule.findMany({ where: { consultancyId: ctx.consultancyId } }));
}

export async function saveRetention(db: Db, ctx: Ctx, rows: Array<{ recordType: string; months: number; enabled: boolean }>): Promise<Result> {
  for (const r of rows) {
    const bad = checkRetention(r.recordType, r.months);
    if (bad) return { ok: false, error: bad };
  }
  for (const r of rows) {
    await db.retentionRule.upsert({ where: { consultancyId_recordType: { consultancyId: ctx.consultancyId, recordType: r.recordType } }, create: { consultancyId: ctx.consultancyId, ...r }, update: { months: r.months, enabled: r.enabled } });
  }
  return { ok: true };
}

const BATCH = 50;

/** One consultancy's retention clean-up. People are handled in small batches so a long backlog never stalls the job runner. */
export async function applyRetention(db: Db, consultancyId: string, now: Date, store: FileStore = getStore()): Promise<Record<string, number>> {
  const rules = effectiveRules(await db.retentionRule.findMany({ where: { consultancyId } }));
  const out: Record<string, number> = {};
  const actor: Actor = { consultancyId, userId: null, ctx: null };
  for (const r of rules) {
    if (!r.enabled) continue;
    const cutoff = retentionCutoff(now, r.months);
    if (r.key === "notifications") {
      out.notifications = (await db.notification.deleteMany({ where: { consultancyId, status: { in: ["SENT", "DELIVERED", "READ", "SKIPPED", "FAILED"] }, createdAt: { lt: cutoff } } })).count;
    } else if (r.key === "resume_uploads") {
      const old = await db.resumeUpload.findMany({ where: { consultancyId, createdAt: { lt: cutoff } }, select: { id: true, key: true }, take: BATCH });
      const files = await removeFiles(old.map((o) => o.key), store);
      if (files !== null && old.length) await db.resumeUpload.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
      out.resume_uploads = files === null ? 0 : old.length;
    } else if (r.key === "rejected_candidates") {
      const old = await db.profile.findMany({ where: { stage: "REJECTED", stageChangedAt: { lt: cutoff }, employee: null, requisition: { client: { consultancyId } } }, select: { id: true }, take: BATCH });
      let n = 0;
      for (const p of old) if ((await eraseCandidateCore(db, actor, p.id, `Past the ${r.months}-month retention period`, "RETENTION", store)).ok) n++;
      out.rejected_candidates = n;
    } else if (r.key === "exited_employees") {
      const old = await db.employee.findMany({ where: { status: "EXITED", exitedOn: { lt: cutoff }, NOT: { name: ERASED_NAME }, client: { consultancyId } }, select: { id: true }, take: BATCH });
      let n = 0;
      for (const e of old) if ((await anonymiseEmployeeCore(db, actor, e.id, `Past the ${r.months}-month retention period`, "RETENTION", store)).ok) n++;
      out.exited_employees = n;
    }
  }
  return out;
}

export async function runRetention(db: Db, now: Date, store?: FileStore): Promise<Record<string, number>> {
  const all = await db.consultancy.findMany({ select: { id: true } });
  const total: Record<string, number> = {};
  for (const c of all) {
    const r = await applyRetention(db, c.id, now, store);
    for (const [k, v] of Object.entries(r)) total[k] = (total[k] ?? 0) + v;
  }
  return total;
}

export const retentionLabel = (key: string): string => retentionType(key)?.label ?? key;
export const RETENTION_KEYS = RETENTION.map((r) => r.key);

// ---- the access log (T28.6) -------------------------------------------------------------------------------------------------------

export async function accessLog(db: Db, ctx: Ctx, o: { action?: string; userId?: string; before?: Date | null; take?: number } = {}) {
  const take = o.take ?? 50;
  const rows = await db.auditLog.findMany({
    where: { consultancyId: ctx.consultancyId, action: o.action && ACCESS_KEYS.includes(o.action) ? o.action : { in: ACCESS_KEYS }, ...(o.userId ? { userId: o.userId } : {}), ...(o.before ? { at: { lt: o.before } } : {}) },
    orderBy: { at: "desc" }, take: take + 1,
  });
  const ids = [...new Set(rows.map((r) => r.userId).filter((v): v is string => !!v))];
  const users = ids.length ? await db.user.findMany({ where: { id: { in: ids }, consultancyId: ctx.consultancyId }, select: { id: true, name: true } }) : [];
  const name = new Map(users.map((u) => [u.id, u.name]));
  const items = rows.slice(0, take).map((r) => ({ id: r.id, at: r.at, action: r.action, entity: r.entity, entityId: r.entityId, who: r.userId ? name.get(r.userId) ?? "Former user" : "Someone using a link" }));
  return { items, next: rows.length > take ? items[items.length - 1]?.at ?? null : null };
}

// ---- own storage, and the AI rule (T28.8) -----------------------------------------------------------------------------------------

export async function setStorageMode(db: Db, ctx: Ctx, clientId: string, mode: string): Promise<Result> {
  if (!isStorageMode(mode)) return { ok: false, error: "Pick shared or the client's own storage" };
  const r = await db.client.updateMany({ where: { id: clientId, ...clientScope(ctx) }, data: { storageMode: mode as StorageMode } });
  return r.count ? { ok: true } : { ok: false, error: "Client not found" };
}

/** Every feature that would send a client's data to a third-party AI service calls this first and stops if it throws. */
export async function assertClientMayUseExternalAi(db: Db, clientId: string): Promise<void> {
  const c = await db.client.findUniqueOrThrow({ where: { id: clientId }, select: { name: true, storageMode: true } });
  assertExternalAiAllowed(c);
}
