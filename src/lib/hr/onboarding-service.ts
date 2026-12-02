// Onboarding, database side (T13): from a joined candidate to an employee, the checklist, document requests,
// background checks and the welcome message.
import type { Plan, PrismaClient } from "@prisma/client";
import { clientScope, getClientFor, type Ctx } from "@/lib/auth/context";
import { EncryptionKeyError, decryptSecret, encryptSecret } from "@/lib/crypto/secret";
import { queueSafely } from "@/lib/notify";
import { hashToken, newToken } from "@/lib/team/invites";
import { istDateKey, formatDate } from "@/lib/time";
import { storeNewDoc, type UploadedFile } from "@/lib/vault/service";
import { addMonthsUtc, isoDate, parseDateInput } from "./dates";
import { BGV_KINDS, CHECKLIST_CATS, DEFAULT_CHECKLIST, MAX_UPLOADS_PER_ITEM, MAX_UPLOADS_PER_REQUEST, PROBATION_MONTHS, REQUEST_CHOICES, REQUEST_DAY_CHOICES, dueFrom, parseChecklistText, readRequestItems, requestLinkState, requestStatus, type ChecklistCat, type RequestItem, type TemplateItem } from "./onboarding";
import { employeeFor, type Result } from "./service";

type Db = PrismaClient;

// ── From a joined candidate ──────────────────────────────────────────────────

/**
 * THE one place that reads the hiring side: candidates the client has marked Joined who are not employees yet.
 * Hiring (M2) may change how "joined" is recorded; if it does, only this function and joinedCandidate() need to follow.
 */
export async function joinedCandidates(db: Db, ctx: Ctx) {
  return db.profile.findMany({
    where: { stage: "JOINED", employee: null, requisition: { client: clientScope(ctx) } },
    orderBy: { stageChangedAt: "desc" },
    take: 100,
    select: { id: true, name: true, phone: true, email: true, stageChangedAt: true, requisition: { select: { title: true, clientId: true, client: { select: { name: true } } } } },
  });
}

export async function joinedCandidate(db: Db, ctx: Ctx, profileId: string) {
  return db.profile.findFirst({
    where: { id: profileId, stage: "JOINED", requisition: { client: clientScope(ctx) } },
    select: { id: true, name: true, phone: true, email: true, stageChangedAt: true, employee: { select: { id: true } }, requisition: { select: { title: true, clientId: true } } },
  });
}

const istDate = (d: Date): Date => new Date(`${istDateKey(d)}T00:00:00.000Z`);

/** Makes the employee record and starts onboarding, carrying over name, phone, email and the role they were hired for. */
export async function startFromJoined(db: Db, ctx: Ctx, profileId: string, today = new Date()): Promise<Result<{ employeeId: string }>> {
  const p = await joinedCandidate(db, ctx, profileId);
  if (!p) return { ok: false, error: "That candidate was not found, or is not marked Joined" };
  if (p.employee) return { ok: true, employeeId: p.employee.id };
  const joinedOn = istDate(p.stageChangedAt);
  try {
    const e = await db.employee.create({
      data: {
        clientId: p.requisition.clientId, name: p.name, email: p.email?.toLowerCase() ?? null, phone: p.phone, designation: p.requisition.title, joinedOn,
        status: "ONBOARDING", profileId: p.id, probationEndsOn: addMonthsUtc(joinedOn, PROBATION_MONTHS),
        jobHistory: { create: { effectiveFrom: joinedOn, designation: p.requisition.title, note: "Joined", createdById: ctx.userId } },
      },
    });
    await startOnboarding(db, ctx, e.id, today);
    return { ok: true, employeeId: e.id };
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") {
      const existing = await db.employee.findFirst({ where: { profileId }, select: { id: true } });
      if (existing) return { ok: true, employeeId: existing.id };
    }
    throw e;
  }
}

// ── The checklist ────────────────────────────────────────────────────────────

export async function loadTemplate(db: Db, clientId: string): Promise<{ items: TemplateItem[]; custom: boolean }> {
  const t = await db.checklistTemplate.findUnique({ where: { clientId } });
  const items = Array.isArray(t?.items) ? (t!.items as unknown as TemplateItem[]).filter((i) => CHECKLIST_CATS.includes(i.category) && typeof i.title === "string") : [];
  return items.length ? { items, custom: true } : { items: [...DEFAULT_CHECKLIST], custom: false };
}

export async function saveTemplate(db: Db, ctx: Ctx, clientId: string, text: string): Promise<Result<{ count: number }>> {
  if (!(await getClientFor(ctx, clientId))) return { ok: false, error: "That client was not found" };
  if (!text.trim()) {
    await db.checklistTemplate.deleteMany({ where: { clientId } });
    return { ok: true, count: DEFAULT_CHECKLIST.length };
  }
  const { items, errors } = parseChecklistText(text);
  if (errors.length) return { ok: false, error: errors.slice(0, 6).join("\n") };
  if (items.length === 0) return { ok: false, error: "Add at least one task, or clear the box to use the standard list" };
  await db.checklistTemplate.upsert({ where: { clientId }, create: { clientId, items: items as never, updatedById: ctx.userId }, update: { items: items as never, updatedById: ctx.userId } });
  return { ok: true, count: items.length };
}

/** Starts onboarding for an existing employee: the checklist comes from the client's list, with due dates from the joining date. */
export async function startOnboarding(db: Db, ctx: Ctx, employeeId: string, _now = new Date()): Promise<Result<{ id: string }>> {
  const e = await employeeFor(db, ctx, employeeId);
  if (!e) return { ok: false, error: "Employee not found" };
  const existing = await db.onboarding.findUnique({ where: { employeeId } });
  if (existing) return { ok: true, id: existing.id };
  const { items } = await loadTemplate(db, e.clientId);
  const o = await db.onboarding.create({ data: { employeeId, clientId: e.clientId, createdById: ctx.userId } });
  await db.checklistItem.createMany({ data: items.map((i, n) => ({ employeeId, scope: "ONBOARDING" as const, category: i.category, title: i.title, owner: i.owner, dueOn: dueFrom(e.joinedOn, i.offsetDays), sortOrder: n })) });
  await db.employee.update({ where: { id: employeeId }, data: { ...(e.status === "ACTIVE" ? { status: "ONBOARDING" as const } : {}), ...(e.probationEndsOn || !e.joinedOn ? {} : { probationEndsOn: addMonthsUtc(e.joinedOn, PROBATION_MONTHS) }) } });
  return { ok: true, id: o.id };
}

export async function setItemDone(db: Db, ctx: Ctx, itemId: string, done: boolean, now = new Date()): Promise<Result<{ employeeId: string }>> {
  const item = await db.checklistItem.findFirst({ where: { id: itemId, employee: { client: clientScope(ctx) } }, select: { id: true, employeeId: true } });
  if (!item) return { ok: false, error: "Item not found" };
  await db.checklistItem.update({ where: { id: itemId }, data: done ? { doneAt: now, doneById: ctx.userId } : { doneAt: null, doneById: null } });
  return { ok: true, employeeId: item.employeeId };
}

export async function addItem(db: Db, ctx: Ctx, employeeId: string, scope: "ONBOARDING" | "EXIT_HANDOVER" | "EXIT_ASSET", i: { category: string; title: string; owner: string; dueOn: string }): Promise<Result> {
  if (!(await employeeFor(db, ctx, employeeId))) return { ok: false, error: "Employee not found" };
  const title = i.title.trim();
  if (title.length < 2 || title.length > 120) return { ok: false, error: "Describe the task in 2 to 120 characters" };
  const category = CHECKLIST_CATS.find((c) => c === i.category) ?? "OTHER";
  const dueOn = parseDateInput(i.dueOn);
  if (dueOn === "invalid") return { ok: false, error: "Enter the due date as a date" };
  const last = await db.checklistItem.aggregate({ where: { employeeId, scope }, _max: { sortOrder: true } });
  await db.checklistItem.create({ data: { employeeId, scope, category, title, owner: i.owner.trim().slice(0, 60) || "HR consultant", dueOn, sortOrder: (last._max.sortOrder ?? 0) + 1 } });
  return { ok: true };
}

export async function removeItem(db: Db, ctx: Ctx, itemId: string): Promise<Result<{ employeeId: string }>> {
  const item = await db.checklistItem.findFirst({ where: { id: itemId, employee: { client: clientScope(ctx) } }, select: { id: true, employeeId: true } });
  if (!item) return { ok: false, error: "Item not found" };
  await db.checklistItem.delete({ where: { id: itemId } });
  return { ok: true, employeeId: item.employeeId };
}

export async function completeOnboarding(db: Db, ctx: Ctx, employeeId: string, now = new Date()): Promise<Result> {
  const e = await employeeFor(db, ctx, employeeId);
  if (!e) return { ok: false, error: "Employee not found" };
  await db.onboarding.updateMany({ where: { employeeId, completedAt: null }, data: { completedAt: now } });
  if (e.status === "ONBOARDING") await db.employee.update({ where: { id: employeeId }, data: { status: "ACTIVE" } });
  return { ok: true };
}

// ── Document requests ────────────────────────────────────────────────────────

export const requestLink = (base: string, token: string): string => `${base}/u/${token}`;

export async function createDocRequest(db: Db, ctx: Ctx, employeeId: string, keys: string[], days: number, now = new Date()): Promise<Result<{ id: string; token: string; expiresAt: Date }>> {
  const e = await employeeFor(db, ctx, employeeId);
  if (!e) return { ok: false, error: "Employee not found" };
  const items = REQUEST_CHOICES.filter((c) => keys.includes(c.key));
  if (items.length === 0) return { ok: false, error: "Tick at least one document to ask for" };
  if (!(REQUEST_DAY_CHOICES as readonly number[]).includes(days)) return { ok: false, error: "Choose 7, 14 or 30 days" };
  const token = newToken();
  let tokenEnc: string;
  try { tokenEnc = encryptSecret(token); } catch (err) { return { ok: false, error: err instanceof EncryptionKeyError ? err.message : "Encryption is not set up" }; }
  const expiresAt = new Date(now.getTime() + days * 86_400_000);
  // A newer request replaces older open ones, so the person is never left with two links to choose between.
  await db.docRequest.updateMany({ where: { employeeId, completedAt: null, revokedAt: null }, data: { revokedAt: now } });
  const r = await db.docRequest.create({ data: { consultancyId: ctx.consultancyId, employeeId, tokenHash: hashToken(token), tokenEnc, expiresAt, items: items as never, createdById: ctx.userId, createdAt: now } });
  return { ok: true, id: r.id, token, expiresAt };
}

export interface RequestMessage {
  consultancyId: string; plan: Plan; clientId: string; consultancyName: string; clientName: string;
  employee: { id: string; name: string; phone: string | null; email: string | null };
  requestId: string; token: string; base: string; expiresAt: Date; kind: "doc_request" | "doc_request_reminder"; missing?: number; round: number;
}

/** WhatsApp and email with the upload link. Same dedupe key = same message, so a rerun never sends twice. */
export async function queueRequestMessages(m: RequestMessage, now = new Date()): Promise<{ whatsapp: string; email: string }> {
  const link = requestLink(m.base, m.token);
  const first = m.employee.name.split(/\s+/)[0] ?? m.employee.name;
  const common = { consultancyId: m.consultancyId, plan: m.plan, clientId: m.clientId };
  const key = `docreq:${m.requestId}:${m.kind}:${m.round}`;
  const missing = m.missing === undefined ? "" : `${m.missing} document${m.missing === 1 ? "" : "s"}`;
  const whatsapp = m.employee.phone ? await queueSafely({ ...common, channel: "WHATSAPP", to: m.employee.phone, template: m.kind, payload: m.kind === "doc_request" ? { consultancy: m.consultancyName, name: first, client: m.clientName, link, expires: formatDate(m.expiresAt) } : { consultancy: m.consultancyName, name: first, missing, link }, dedupeKey: `${key}:wa` }, now) : "none";
  const email = m.employee.email ? await queueSafely({ ...common, channel: "EMAIL", to: m.employee.email, template: m.kind, payload: { name: first, client: m.clientName, consultancy: m.consultancyName, expires: formatDate(m.expiresAt), missing, href: `/u/${m.token}` }, dedupeKey: `${key}:em` }, now) : "none";
  return { whatsapp, email };
}

export interface RequestView { id: string; createdAt: Date; expiresAt: Date; revokedAt: Date | null; completedAt: Date | null; openedAt: Date | null; remindersSent: number; items: RequestItem[]; received: Map<string, number> }

export async function requestsFor(db: Db, employeeId: string): Promise<RequestView[]> {
  const reqs = await db.docRequest.findMany({ where: { employeeId }, orderBy: { createdAt: "desc" }, take: 5 });
  const out: RequestView[] = [];
  for (const r of reqs) {
    const groups = await db.vaultDoc.groupBy({ by: ["requestKey"], where: { requestId: r.id, deletedAt: null }, _count: { _all: true } });
    out.push({ id: r.id, createdAt: r.createdAt, expiresAt: r.expiresAt, revokedAt: r.revokedAt, completedAt: r.completedAt, openedAt: r.openedAt, remindersSent: r.remindersSent, items: readRequestItems(r.items), received: new Map(groups.filter((g) => g.requestKey).map((g) => [g.requestKey!, g._count._all])) });
  }
  return out;
}

export async function withdrawRequest(db: Db, ctx: Ctx, requestId: string, now = new Date()): Promise<Result> {
  const r = await db.docRequest.findFirst({ where: { id: requestId, consultancyId: ctx.consultancyId, employee: { client: clientScope(ctx) } }, select: { id: true } });
  if (!r) return { ok: false, error: "Request not found" };
  await db.docRequest.update({ where: { id: requestId }, data: { revokedAt: now } });
  return { ok: true };
}

export function tokenOf(r: { tokenEnc: string }): string | null { return decryptSecret(r.tokenEnc); }

// ── What the new joiner sees ─────────────────────────────────────────────────

export type PublicRequest =
  | { ok: true; request: { id: string; expiresAt: Date; items: RequestItem[]; received: Map<string, number>; complete: boolean }; employee: { id: string; firstName: string }; consultancy: { id: string; name: string; logoKey: string | null; logoUpdatedAt: Date | null; brandColor: string | null }; clientName: string }
  | { ok: false; reason: "invalid" | "expired" | "withdrawn" };

export async function lookupRequest(db: Db, token: string, now = new Date(), markOpened = true): Promise<PublicRequest> {
  if (!token || token.length > 200) return { ok: false, reason: "invalid" };
  const r = await db.docRequest.findUnique({ where: { tokenHash: hashToken(token) }, include: { employee: { select: { id: true, name: true, client: { select: { name: true, consultancy: { select: { id: true, name: true, logoKey: true, logoUpdatedAt: true, brandColor: true } } } } } } } });
  if (!r) return { ok: false, reason: "invalid" };
  const state = requestLinkState(r, now);
  if (state === "withdrawn" || state === "expired") return { ok: false, reason: state };
  if (markOpened && !r.openedAt) await db.docRequest.update({ where: { id: r.id }, data: { openedAt: now } });
  const groups = await db.vaultDoc.groupBy({ by: ["requestKey"], where: { requestId: r.id, deletedAt: null }, _count: { _all: true } });
  const received = new Map(groups.filter((g) => g.requestKey).map((g) => [g.requestKey!, g._count._all]));
  const items = readRequestItems(r.items);
  return { ok: true, request: { id: r.id, expiresAt: r.expiresAt, items, received, complete: requestStatus(items, received.keys()).complete }, employee: { id: r.employee.id, firstName: r.employee.name.split(/\s+/)[0] ?? r.employee.name }, consultancy: r.employee.client.consultancy, clientName: r.employee.client.name };
}

/** A file from the new joiner. Nothing here reads anything back: the page only learns that the upload was received. */
export async function uploadForRequest(db: Db, token: string, key: string, file: UploadedFile, now = new Date()): Promise<Result<{ complete: boolean }>> {
  const found = await lookupRequest(db, token, now, false);
  if (!found.ok) return { ok: false, error: found.reason === "expired" ? "This link has expired. Ask for a new one." : "This link is not available." };
  const item = found.request.items.find((i) => i.key === key);
  if (!item) return { ok: false, error: "That document is not on your list" };
  const total = [...found.request.received.values()].reduce((a, b) => a + b, 0);
  if (total >= MAX_UPLOADS_PER_REQUEST) return { ok: false, error: "You have reached the upload limit for this link. Please contact your HR consultant." };
  if ((found.request.received.get(key) ?? 0) >= MAX_UPLOADS_PER_ITEM) return { ok: false, error: `You have already uploaded ${MAX_UPLOADS_PER_ITEM} files for this item. Please contact your HR consultant if something is wrong.` };
  const emp = await db.employee.findUniqueOrThrow({ where: { id: found.employee.id }, select: { id: true, name: true, clientId: true } });
  const res = await storeNewDoc(db, { consultancyId: found.consultancy.id, clientId: emp.clientId, employeeId: emp.id, category: item.category === "OTHER" ? "OTHER" : item.category, title: `${item.label}: ${emp.name}`, createdById: null, createdByLabel: "Employee upload link", file, requestId: found.request.id, requestKey: key });
  if (!res.ok) return res;
  const received = new Set([...found.request.received.keys(), key]);
  const complete = requestStatus(found.request.items, received).complete;
  if (complete && !found.request.complete) {
    await db.docRequest.update({ where: { id: found.request.id }, data: { completedAt: now } });
    await notifyDocsComplete(db, emp.id, emp.name, emp.clientId, found.consultancy.id, found.request.id, now);
  }
  return { ok: true, complete };
}

async function notifyDocsComplete(db: Db, employeeId: string, name: string, clientId: string, consultancyId: string, requestId: string, now: Date): Promise<void> {
  const [admins, assigned, c] = await Promise.all([
    db.user.findMany({ where: { consultancyId, role: "ADMIN", active: true }, select: { id: true } }),
    db.clientAssignment.findMany({ where: { clientId, user: { active: true } }, select: { userId: true } }),
    db.consultancy.findUniqueOrThrow({ where: { id: consultancyId }, select: { plan: true } }),
  ]);
  for (const userId of new Set([...admins.map((a) => a.id), ...assigned.map((a) => a.userId)])) {
    await queueSafely({ consultancyId, plan: c.plan, clientId, channel: "IN_APP", to: userId, template: "hr_reminder", payload: { title: `${name} has uploaded all the requested documents`, body: "Review them in the vault.", href: `/app/employees/${employeeId}/onboarding` }, dedupeKey: `docreq:${requestId}:complete:${userId}` }, now);
  }
}

// ── Background checks ────────────────────────────────────────────────────────

export interface BgvInput { kind: string; vendor: string; requestedOn: string; status: string; completedOn: string; note: string }

const BGV_STATES = ["REQUESTED", "IN_PROGRESS", "CLEAR", "DISCREPANCY"] as const;

export async function saveBgv(db: Db, ctx: Ctx, employeeId: string, id: string | null, i: BgvInput, report?: UploadedFile | null): Promise<Result> {
  const e = await employeeFor(db, ctx, employeeId);
  if (!e) return { ok: false, error: "Employee not found" };
  const kind = i.kind.trim();
  if (!kind || kind.length > 60) return { ok: false, error: "Say which check this is" };
  if (!(BGV_KINDS as readonly string[]).includes(kind) && kind.length < 2) return { ok: false, error: "Say which check this is" };
  const status = BGV_STATES.find((s) => s === i.status);
  if (!status) return { ok: false, error: "Pick a status" };
  const requestedOn = parseDateInput(i.requestedOn) ?? new Date(isoDate(new Date()));
  const completedOn = parseDateInput(i.completedOn);
  if (requestedOn === "invalid" || completedOn === "invalid") return { ok: false, error: "Enter dates as dates" };
  const data = { kind, vendor: i.vendor.trim().slice(0, 80) || null, status, requestedOn, completedOn: status === "CLEAR" || status === "DISCREPANCY" ? (completedOn ?? new Date(isoDate(new Date()))) : null, note: i.note.trim().slice(0, 500) || null };
  let checkId = id;
  if (id) {
    const r = await db.bgvCheck.updateMany({ where: { id, employeeId }, data });
    if (r.count !== 1) return { ok: false, error: "Check not found" };
  } else {
    checkId = (await db.bgvCheck.create({ data: { employeeId, createdById: ctx.userId, ...data } })).id;
  }
  if (report && report.bytes.length > 0) {
    const doc = await storeNewDoc(db, { consultancyId: ctx.consultancyId, clientId: e.clientId, employeeId, category: "BGV", title: `Background check report (${kind}): ${e.name}`, createdById: ctx.userId, file: report });
    if (!doc.ok) return doc;
    await db.bgvCheck.update({ where: { id: checkId! }, data: { reportDocId: doc.id } });
  }
  return { ok: true };
}

export async function deleteBgv(db: Db, ctx: Ctx, id: string): Promise<Result<{ employeeId: string }>> {
  const c = await db.bgvCheck.findFirst({ where: { id, employee: { client: clientScope(ctx) } }, select: { id: true, employeeId: true } });
  if (!c) return { ok: false, error: "Check not found" };
  await db.bgvCheck.delete({ where: { id } });
  return { ok: true, employeeId: c.employeeId };
}

// ── Welcome message ──────────────────────────────────────────────────────────

export async function sendWelcome(db: Db, ctx: Ctx, employeeId: string, details: string, now = new Date()): Promise<Result<{ sent: string }>> {
  const e = await employeeFor(db, ctx, employeeId);
  if (!e) return { ok: false, error: "Employee not found" };
  if (!e.joinedOn) return { ok: false, error: "Set the joining date first" };
  if (!e.phone && !e.email) return { ok: false, error: "Add a phone number or email for this person first" };
  const text = details.replace(/\s+/g, " ").trim();
  if (text.length < 5) return { ok: false, error: "Write the day-one details: where to report, at what time, whom to ask for" };
  if (text.length > 600) return { ok: false, error: "Keep the day-one details under 600 characters" };
  const first = e.name.split(/\s+/)[0] ?? e.name;
  const payload = { name: first, client: e.client.name, date: formatDate(e.joinedOn), details: text };
  const common = { consultancyId: ctx.consultancyId, plan: ctx.plan, clientId: e.clientId };
  const stamp = now.getTime();
  const wa = e.phone ? await queueSafely({ ...common, channel: "WHATSAPP", to: e.phone, template: "welcome_day_one", payload, dedupeKey: `welcome:${employeeId}:${stamp}:wa` }, now) : "none";
  const em = e.email ? await queueSafely({ ...common, channel: "EMAIL", to: e.email, template: "welcome_day_one", payload, dedupeKey: `welcome:${employeeId}:${stamp}:em` }, now) : "none";
  await db.onboarding.updateMany({ where: { employeeId }, data: { dayOneDetails: text, welcomeSentAt: now } });
  const via = [wa === "queued" ? "WhatsApp" : "", em === "queued" ? "email" : ""].filter(Boolean).join(" and ");
  return via ? { ok: true, sent: via } : { ok: false, error: "Nothing could be queued. Check the phone number and that WhatsApp reminders are switched on for this client." };
}

export type { ChecklistCat };
