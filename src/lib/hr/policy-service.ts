// Policies, handbooks, acknowledgements and the POSH records, database side (T18). Every query is scoped through clientScope,
// so a consultant reaches only their assigned clients; the public acknowledgement page goes by its hashed, expiring token.
import type { Plan, PrismaClient } from "@prisma/client";
import { clientScope, getClientFor, type Ctx } from "@/lib/auth/context";
import { EncryptionKeyError, decryptSecret, encryptSecret, hasEncryptionKey } from "@/lib/crypto/secret";
import { parseBlocks } from "@/lib/docs/blocks";
import { renderPdf } from "@/lib/docs/pdf";
import { loadImage } from "@/lib/docs/service";
import { pdfFileName } from "@/lib/docs/rules";
import { queueSafely } from "@/lib/notify";
import { getStore } from "@/lib/storage";
import { hashToken, newToken } from "@/lib/team/invites";
import { formatDate, istToday } from "@/lib/time";
import { daysBetween, isoDate, parseDateInput } from "./dates";
import {
  ACK_DAY_CHOICES, canRemind, checkAckName, checkBody, checkHandbook, checkValues, defaultValues, fillPolicy, handbookText, parseEffective, parseMembers, poshCheck, readMembers, reportDue, resolveAuto, strayMarks, withDraftNotice,
  type HandbookItem, type Values,
} from "./policy";
import { templateByKey } from "./policy-templates";
import { employeeScope, type Result } from "./service";

type Db = PrismaClient;

const where = (ctx: Ctx) => ({ client: clientScope(ctx) });
const P2002 = (e: unknown): boolean => typeof e === "object" && e !== null && (e as { code?: string }).code === "P2002";

// ── The PDF ──────────────────────────────────────────────────────────────────

async function makePdf(db: Db, consultancyId: string, title: string, text: string, ref: string | null, now: Date): Promise<{ bytes: Uint8Array; pages: number }> {
  const c = await db.consultancy.findUniqueOrThrow({ where: { id: consultancyId } });
  const store = getStore();
  const logo = await loadImage(store, c.logoKey, c.logoType);
  const pdf = await renderPdf({
    title, blocks: parseBlocks(text),
    brand: { name: c.name, address: c.address, contact: [c.contactEmail, c.contactPhone].filter(Boolean).join(" · ") || null, color: c.brandColor },
    logo, signature: null, ref, createdAt: now,
  });
  return { bytes: pdf.bytes, pages: pdf.pages };
}

async function storePdf(consultancyId: string, folder: string, id: string, version: number, bytes: Uint8Array): Promise<string> {
  const key = `policies/${consultancyId}/${folder}/${id}/v${version}.pdf`;
  await getStore().put(key, Buffer.from(bytes), "application/pdf");
  return key;
}

const dateOrNull = (raw: string | undefined, today: Date): { ok: true; date: Date | null } | { ok: false; error: string } => {
  const d = parseDateInput(raw);
  if (!d) return { ok: true, date: null };
  if (d === "invalid") return { ok: false, error: "The review date must be a date" };
  if (d.getTime() > today.getTime()) return { ok: false, error: "The review date cannot be in the future" };
  if (daysBetween(d, today) > 1100) return { ok: false, error: "The review date is more than three years back: have the wording checked again" };
  return { ok: true, date: d };
};

// ── Policies (T18.1, T18.2, T18.4) ───────────────────────────────────────────

export interface VersionInput { effectiveFrom?: string; reviewedOn?: string; note?: string }

export async function createPolicy(db: Db, ctx: Ctx, clientId: string, templateKey: string, rawValues: Values, input: VersionInput, now = new Date()): Promise<Result<{ id: string }>> {
  const client = await getClientFor(ctx, clientId);
  if (!client) return { ok: false, error: "Client not found" };
  const t = templateByKey(templateKey);
  if (!t) return { ok: false, error: "Choose a policy template" };
  const today = istToday(now);
  if (await db.policy.findFirst({ where: { clientId, templateKey, archivedAt: null }, select: { id: true } })) return { ok: false, error: `${client.name} already has a ${t.name.toLowerCase()}. Open it and make a new version instead.` };
  const v = checkValues(t.fields, rawValues);
  if (!v.ok) return { ok: false, error: `${t.fields.find((f) => v.errors[f.key])?.label ?? "A detail"}: ${Object.values(v.errors)[0]}` };
  const eff = parseEffective(input.effectiveFrom, today);
  if (!eff.ok) return eff;
  const rev = dateOrNull(input.reviewedOn, today);
  if (!rev.ok) return rev;
  const body = fillPolicy(t.body, t.fields, v.values, null);
  if (body.unknown.length) return { ok: false, error: `The template uses a field it does not define: ${body.unknown.join(", ")}` };
  const id = crypto.randomUUID().replace(/-/g, "");
  const key = await renderAndStore(db, ctx, { folder: "policy", id, version: 1, title: t.title, body: body.text, clientName: client.name, effective: eff.date, reviewed: !!rev.date, now });
  try {
    await db.policy.create({ data: { id, clientId, templateKey, title: t.title, createdById: ctx.userId, createdAt: now, versions: { create: { version: 1, title: t.title, body: body.text, values: v.values, effectiveFrom: eff.date, note: input.note?.trim().slice(0, 300) || "First version", reviewedOn: rev.date, fileKey: key.fileKey, fileName: pdfFileName(t.title, client.name), size: key.size, createdById: ctx.userId, createdAt: now } } } });
  } catch (e) {
    await getStore().delete(key.fileKey).catch(() => undefined);
    throw e;
  }
  return { ok: true, id };
}

async function renderAndStore(db: Db, ctx: Ctx, p: { folder: "policy" | "handbook"; id: string; version: number; title: string; body: string; clientName: string; effective: Date; reviewed: boolean; now: Date }): Promise<{ fileKey: string; size: number }> {
  const text = withDraftNotice(resolveAuto(p.body, { company: p.clientName, effective: p.effective, version: p.version }), p.reviewed);
  const pdf = await makePdf(db, ctx.consultancyId, p.title, text, `Version ${p.version}`, p.now);
  const fileKey = await storePdf(ctx.consultancyId, p.folder, p.id, p.version, pdf.bytes);
  return { fileKey, size: pdf.bytes.length };
}

/** A new version: from changed details (mode "details", the template text is filled again) or from edited wording (mode "text"). */
export async function addPolicyVersion(db: Db, ctx: Ctx, policyId: string, mode: "details" | "text", data: { values?: Values; body?: string }, input: VersionInput, now = new Date()): Promise<Result<{ version: number }>> {
  const policy = await db.policy.findFirst({ where: { id: policyId, ...where(ctx) }, include: { client: { select: { name: true } }, versions: { orderBy: { version: "desc" }, take: 1 } } });
  if (!policy || !policy.versions[0]) return { ok: false, error: "Policy not found" };
  if (policy.archivedAt) return { ok: false, error: "This policy is archived" };
  const last = policy.versions[0];
  const today = istToday(now);
  const eff = parseEffective(input.effectiveFrom, today);
  if (!eff.ok) return eff;
  const rev = dateOrNull(input.reviewedOn, today);
  if (!rev.ok) return rev;
  let body: string;
  let values = (last.values && typeof last.values === "object" ? last.values : {}) as Values;
  if (mode === "details") {
    const t = templateByKey(policy.templateKey);
    if (!t) return { ok: false, error: "The template for this policy is no longer available: edit the wording instead" };
    const v = checkValues(t.fields, data.values ?? {});
    if (!v.ok) return { ok: false, error: `${t.fields.find((f) => v.errors[f.key])?.label ?? "A detail"}: ${Object.values(v.errors)[0]}` };
    values = v.values;
    body = fillPolicy(t.body, t.fields, v.values, null).text;
  } else {
    body = (data.body ?? "").replace(/\r\n?/g, "\n").trim();
    const bad = checkBody(body);
    if (bad) return { ok: false, error: bad };
    const stray = strayMarks(body);
    if (stray.length) return { ok: false, error: `The text has {{${stray[0]}}}, which is not a field. Remove the braces, or use only {{company}}, {{effective}} and {{version}}.` };
    if (body === last.body && eff.date.getTime() === last.effectiveFrom.getTime() && (rev.date?.getTime() ?? 0) === (last.reviewedOn?.getTime() ?? 0)) return { ok: false, error: "Nothing has changed" };
  }
  const version = last.version + 1;
  const stored = await renderAndStore(db, ctx, { folder: "policy", id: policy.id, version, title: policy.title, body, clientName: policy.client.name, effective: eff.date, reviewed: !!rev.date, now });
  try {
    await db.policyVersion.create({ data: { policyId, version, title: policy.title, body, values, effectiveFrom: eff.date, note: input.note?.trim().slice(0, 300) || null, reviewedOn: rev.date, fileKey: stored.fileKey, fileName: pdfFileName(policy.title, policy.client.name), size: stored.size, createdById: ctx.userId, createdAt: now } });
  } catch (e) {
    await getStore().delete(stored.fileKey).catch(() => undefined);
    if (P2002(e)) return { ok: false, error: "Someone just saved a new version. Reload the page and try again." };
    throw e;
  }
  await db.policy.update({ where: { id: policyId }, data: { currentVersion: version } });
  return { ok: true, version };
}

export async function archivePolicy(db: Db, ctx: Ctx, policyId: string, archive: boolean, now = new Date()): Promise<Result> {
  const p = await db.policy.findFirst({ where: { id: policyId, ...where(ctx) }, select: { id: true } });
  if (!p) return { ok: false, error: "Policy not found" };
  await db.policy.update({ where: { id: policyId }, data: { archivedAt: archive ? now : null } });
  return { ok: true };
}

export async function policyFull(db: Db, ctx: Ctx, id: string) {
  return db.policy.findFirst({
    where: { id, ...where(ctx) },
    include: { client: { select: { id: true, name: true } }, versions: { orderBy: { version: "desc" }, include: { issues: { orderBy: { createdAt: "desc" }, include: { acks: { select: { id: true, acknowledgedAt: true, openedAt: true, sentAt: true } } } } } } },
  });
}

// ── Handbook (T18.3) ─────────────────────────────────────────────────────────

export interface HandbookInput extends VersionInput { title: string; intro: string; policyIds: string[] }

async function handbookItems(db: Db, ctx: Ctx, clientId: string, clientName: string, policyIds: string[]): Promise<{ ok: true; items: HandbookItem[] } | { ok: false; error: string }> {
  const policies = await db.policy.findMany({ where: { id: { in: policyIds }, clientId, archivedAt: null, ...where(ctx) }, include: { versions: { orderBy: { version: "desc" }, take: 1 } } });
  const byId = new Map(policies.map((p) => [p.id, p]));
  const items: HandbookItem[] = [];
  for (const id of policyIds) {
    const p = byId.get(id);
    const v = p?.versions[0];
    if (!p || !v) return { ok: false, error: "One of the chosen policies was not found for this client" };
    items.push({ policyId: p.id, versionId: v.id, title: p.title, version: v.version, effectiveFrom: isoDate(v.effectiveFrom), body: resolveAuto(v.body, { company: clientName, effective: v.effectiveFrom, version: v.version }), reviewed: !!v.reviewedOn });
  }
  return { ok: true, items };
}

async function buildHandbook(db: Db, ctx: Ctx, h: { id: string; clientName: string; clientId: string; version: number }, input: HandbookInput, now: Date) {
  const today = istToday(now);
  const bad = checkHandbook(input.policyIds, input.title, input.intro);
  if (bad) return { ok: false as const, error: bad };
  const eff = parseEffective(input.effectiveFrom, today);
  if (!eff.ok) return eff;
  const got = await handbookItems(db, ctx, h.clientId, h.clientName, [...new Set(input.policyIds)]);
  if (!got.ok) return got;
  const allReviewed = got.items.every((i) => i.reviewed);
  const text = withDraftNotice(handbookText({ company: h.clientName, intro: input.intro, effective: eff.date, version: h.version, items: got.items }), allReviewed);
  const pdf = await makePdf(db, ctx.consultancyId, input.title.trim(), text, `Version ${h.version}`, now);
  const fileKey = await storePdf(ctx.consultancyId, "handbook", h.id, h.version, pdf.bytes);
  return { ok: true as const, items: got.items, allReviewed, effective: eff.date, fileKey, size: pdf.bytes.length };
}

export async function createHandbook(db: Db, ctx: Ctx, clientId: string, input: HandbookInput, now = new Date()): Promise<Result<{ id: string }>> {
  const client = await getClientFor(ctx, clientId);
  if (!client) return { ok: false, error: "Client not found" };
  const id = crypto.randomUUID().replace(/-/g, "");
  const built = await buildHandbook(db, ctx, { id, clientName: client.name, clientId, version: 1 }, input, now);
  if (!built.ok) return built;
  const title = input.title.trim();
  try {
    await db.handbook.create({ data: { id, clientId, title, createdById: ctx.userId, createdAt: now, versions: { create: { version: 1, title, intro: input.intro.trim() || null, items: built.items.map(({ body: _b, reviewed: _r, ...rest }) => rest), effectiveFrom: built.effective, note: input.note?.trim().slice(0, 300) || "First edition", allReviewed: built.allReviewed, fileKey: built.fileKey, fileName: pdfFileName(title, client.name), size: built.size, createdById: ctx.userId, createdAt: now } } } });
  } catch (e) {
    await getStore().delete(built.fileKey).catch(() => undefined);
    throw e;
  }
  return { ok: true, id };
}

/** A new edition picks up the current version of every chosen policy. */
export async function addHandbookVersion(db: Db, ctx: Ctx, handbookId: string, input: HandbookInput, now = new Date()): Promise<Result<{ version: number }>> {
  const h = await db.handbook.findFirst({ where: { id: handbookId, ...where(ctx) }, include: { client: { select: { id: true, name: true } }, versions: { orderBy: { version: "desc" }, take: 1, select: { version: true } } } });
  if (!h || !h.versions[0]) return { ok: false, error: "Handbook not found" };
  if (h.archivedAt) return { ok: false, error: "This handbook is archived" };
  const version = h.versions[0].version + 1;
  const built = await buildHandbook(db, ctx, { id: h.id, clientName: h.client.name, clientId: h.client.id, version }, input, now);
  if (!built.ok) return built;
  const title = input.title.trim();
  try {
    await db.handbookVersion.create({ data: { handbookId, version, title, intro: input.intro.trim() || null, items: built.items.map(({ body: _b, reviewed: _r, ...rest }) => rest), effectiveFrom: built.effective, note: input.note?.trim().slice(0, 300) || null, allReviewed: built.allReviewed, fileKey: built.fileKey, fileName: pdfFileName(title, h.client.name), size: built.size, createdById: ctx.userId, createdAt: now } });
  } catch (e) {
    await getStore().delete(built.fileKey).catch(() => undefined);
    if (P2002(e)) return { ok: false, error: "Someone just saved a new edition. Reload the page and try again." };
    throw e;
  }
  await db.handbook.update({ where: { id: handbookId }, data: { currentVersion: version, title } });
  return { ok: true, version };
}

export async function handbookFull(db: Db, ctx: Ctx, id: string) {
  return db.handbook.findFirst({
    where: { id, ...where(ctx) },
    include: { client: { select: { id: true, name: true } }, versions: { orderBy: { version: "desc" }, include: { issues: { orderBy: { createdAt: "desc" }, include: { acks: { select: { id: true, acknowledgedAt: true, openedAt: true, sentAt: true } } } } } } },
  });
}

// ── Files for staff ──────────────────────────────────────────────────────────

export async function versionFile(db: Db, ctx: Ctx, kind: "policy" | "handbook", versionId: string): Promise<{ name: string; bytes: Buffer } | null> {
  const v = kind === "policy"
    ? await db.policyVersion.findFirst({ where: { id: versionId, policy: where(ctx) }, select: { fileKey: true, fileName: true } })
    : await db.handbookVersion.findFirst({ where: { id: versionId, handbook: where(ctx) }, select: { fileKey: true, fileName: true } });
  if (!v) return null;
  const bytes = await getStore().get(v.fileKey).catch(() => null);
  return bytes ? { name: v.fileName, bytes } : null;
}

// ── Acknowledgements (T18.5) ─────────────────────────────────────────────────

export const ackLink = (base: string, token: string): string => `${base}/ack/${token}`;
const STAFF_STATUSES = ["ACTIVE", "ON_NOTICE", "ONBOARDING"] as const;

type Recipient = { id: string; name: string; phone: string | null; email: string | null; clientId: string };

async function queueAck(m: { ctx: { consultancyId: string; plan: Plan; consultancyName: string }; emp: Recipient; token: string; base: string; title: string; expiresAt: Date; reminder: boolean; stamp: string }, now: Date): Promise<boolean> {
  const first = m.emp.name.split(/\s+/)[0] ?? m.emp.name;
  const template = m.reminder ? "policy_ack_reminder" : "policy_ack";
  const common = { consultancyId: m.ctx.consultancyId, plan: m.ctx.plan, clientId: m.emp.clientId };
  const wa = m.reminder
    ? { name: first, title: m.title, link: ackLink(m.base, m.token), expires: formatDate(m.expiresAt) }
    : { name: first, consultancy: m.ctx.consultancyName, title: m.title, link: ackLink(m.base, m.token), expires: formatDate(m.expiresAt) };
  const a = m.emp.phone ? await queueSafely({ ...common, channel: "WHATSAPP", to: m.emp.phone, template, payload: wa, dedupeKey: `policyack:${m.stamp}:wa` }, now) : "none";
  const b = m.emp.email ? await queueSafely({ ...common, channel: "EMAIL", to: m.emp.email, template, payload: { ...wa, link: undefined, href: `/ack/${m.token}` }, dedupeKey: `policyack:${m.stamp}:em` }, now) : "none";
  return a === "queued" || b === "queued";
}

export interface SendResult { issueId: string; total: number; sent: number; noContact: number; alreadyDone: number }

/** Sends a policy or handbook version to everyone currently working at the client, each with their own link. People who already acknowledged this same version are left out. */
export async function sendForAck(db: Db, ctx: Ctx, p: { kind: "policy" | "handbook"; versionId: string; days: number; note?: string; allowDraft: boolean }, base: string, now = new Date()): Promise<Result<SendResult>> {
  if (!(ACK_DAY_CHOICES as readonly number[]).includes(p.days)) return { ok: false, error: "Choose how long the links should work" };
  const v = p.kind === "policy"
    ? await db.policyVersion.findFirst({ where: { id: p.versionId, policy: where(ctx) }, include: { policy: { select: { clientId: true, title: true, archivedAt: true, currentVersion: true } } } })
    : await db.handbookVersion.findFirst({ where: { id: p.versionId, handbook: where(ctx) }, include: { handbook: { select: { clientId: true, title: true, archivedAt: true, currentVersion: true } } } });
  if (!v) return { ok: false, error: "Not found" };
  const owner = "policy" in v ? v.policy : v.handbook;
  if (owner.archivedAt) return { ok: false, error: "This is archived" };
  if (v.version !== owner.currentVersion) return { ok: false, error: "Only the latest version can be sent. Send the newest one." };
  const reviewed = "policy" in v ? !!(v as { reviewedOn: Date | null }).reviewedOn : (v as { allReviewed: boolean }).allReviewed;
  if (!reviewed && !p.allowDraft) return { ok: false, error: "This wording has not been checked by a lawyer. Tick the box to send it anyway." };
  const title = `${owner.title}${p.kind === "policy" ? `, version ${v.version}` : `, edition ${v.version}`}`;
  const clientId = owner.clientId;
  const people = await db.employee.findMany({ where: { clientId, status: { in: [...STAFF_STATUSES] }, client: clientScope(ctx) }, select: { id: true, name: true, phone: true, email: true, clientId: true } });
  if (people.length === 0) return { ok: false, error: "There is no one currently working at this client to send it to" };
  const already = new Set(
    (await db.policyAck.findMany({ where: { acknowledgedAt: { not: null }, issue: p.kind === "policy" ? { policyVersionId: v.id } : { handbookVersionId: v.id } }, select: { employeeId: true } })).map((a) => a.employeeId),
  );
  const todo = people.filter((x) => !already.has(x.id));
  if (todo.length === 0) return { ok: false, error: "Everyone has already acknowledged this version" };
  // An earlier open issue of the same version is closed, so each person holds one live link.
  await db.policyIssue.updateMany({ where: { closedAt: null, ...(p.kind === "policy" ? { policyVersionId: v.id } : { handbookVersionId: v.id }) }, data: { closedAt: now } });
  const expiresAt = new Date(now.getTime() + p.days * 86_400_000);
  const issue = await db.policyIssue.create({ data: { clientId, title, expiresAt, note: p.note?.trim().slice(0, 300) || null, createdById: ctx.userId, createdAt: now, ...(p.kind === "policy" ? { policyVersionId: v.id } : { handbookVersionId: v.id }) } });
  const keyed = hasEncryptionKey();
  let sent = 0, noContact = 0;
  for (const emp of todo) {
    const token = newToken();
    const ack = await db.policyAck.create({ data: { issueId: issue.id, employeeId: emp.id, tokenHash: hashToken(token), tokenEnc: keyed ? encryptSecret(token) : null, createdAt: now } });
    const ok = await queueAck({ ctx, emp, token, base, title, expiresAt, reminder: false, stamp: ack.id }, now);
    if (ok) { sent++; await db.policyAck.update({ where: { id: ack.id }, data: { sentAt: now } }); } else noContact++;
  }
  return { ok: true, issueId: issue.id, total: todo.length, sent, noContact, alreadyDone: already.size };
}

/** Reminds everyone in an issue who has not acknowledged: at most every two days and five times. Needs the stored copy of the link. */
export async function remindIssue(db: Db, ctx: Ctx, issueId: string, base: string, now = new Date()): Promise<Result<{ reminded: number; skipped: number; cannot: number }>> {
  const issue = await db.policyIssue.findFirst({ where: { id: issueId, client: clientScope(ctx) }, include: { acks: { where: { acknowledgedAt: null }, include: { employee: { select: { id: true, name: true, phone: true, email: true, clientId: true, status: true } } } } } });
  if (!issue) return { ok: false, error: "Not found" };
  if (issue.closedAt || issue.expiresAt.getTime() <= now.getTime()) return { ok: false, error: "These links have expired or were closed. Send it again." };
  let reminded = 0, skipped = 0, cannot = 0;
  for (const a of issue.acks) {
    if (a.employee.status === "EXITED") { skipped++; continue; }
    if (!canRemind(a, now)) { skipped++; continue; }
    let token: string | null = null;
    try { token = decryptSecret(a.tokenEnc); } catch (e) { if (!(e instanceof EncryptionKeyError)) throw e; }
    if (!token) { cannot++; continue; }
    const ok = await queueAck({ ctx, emp: a.employee, token, base, title: issue.title, expiresAt: issue.expiresAt, reminder: true, stamp: `${a.id}:r${a.remindCount + 1}` }, now);
    if (!ok) { cannot++; continue; }
    await db.policyAck.update({ where: { id: a.id }, data: { lastRemindedAt: now, remindCount: { increment: 1 } } });
    reminded++;
  }
  return { ok: true, reminded, skipped, cannot };
}

/** A fresh link for one person, shown once to the consultant to hand over by hand; the old link stops working. */
export async function renewAck(db: Db, ctx: Ctx, ackId: string, base: string, send: boolean, now = new Date()): Promise<Result<{ link: string; sent: boolean }>> {
  const a = await db.policyAck.findFirst({ where: { id: ackId, issue: { client: clientScope(ctx) } }, include: { issue: true, employee: { select: { id: true, name: true, phone: true, email: true, clientId: true, status: true } } } });
  if (!a) return { ok: false, error: "Not found" };
  if (a.acknowledgedAt) return { ok: false, error: "This person has already acknowledged" };
  if (a.issue.closedAt || a.issue.expiresAt.getTime() <= now.getTime()) return { ok: false, error: "These links have expired or were closed. Send it again." };
  if (a.employee.status === "EXITED") return { ok: false, error: "This person has left" };
  const token = newToken();
  await db.policyAck.update({ where: { id: ackId }, data: { tokenHash: hashToken(token), tokenEnc: hasEncryptionKey() ? encryptSecret(token) : null } });
  let sent = false;
  if (send) {
    sent = await queueAck({ ctx, emp: a.employee, token, base, title: a.issue.title, expiresAt: a.issue.expiresAt, reminder: false, stamp: `${a.id}:n${now.getTime()}` }, now);
    if (sent) await db.policyAck.update({ where: { id: ackId }, data: { sentAt: now } });
  }
  return { ok: true, link: ackLink(base, token), sent };
}

export async function closeIssue(db: Db, ctx: Ctx, issueId: string, now = new Date()): Promise<Result> {
  const i = await db.policyIssue.findFirst({ where: { id: issueId, client: clientScope(ctx) }, select: { id: true } });
  if (!i) return { ok: false, error: "Not found" };
  await db.policyIssue.update({ where: { id: issueId }, data: { closedAt: now } });
  return { ok: true };
}

/** Who has and has not acknowledged an issue. */
export async function issueRows(db: Db, ctx: Ctx, issueId: string) {
  const issue = await db.policyIssue.findFirst({
    where: { id: issueId, client: clientScope(ctx) },
    include: { client: { select: { id: true, name: true } }, acks: { include: { employee: { select: { id: true, name: true, empCode: true, designation: true, phone: true, email: true, status: true } } }, orderBy: { employee: { name: "asc" } } } },
  });
  return issue;
}

/** Recent issues for the list page. */
export async function recentIssues(db: Db, ctx: Ctx, take = 20) {
  return db.policyIssue.findMany({ where: { client: clientScope(ctx) }, orderBy: { createdAt: "desc" }, take, include: { client: { select: { name: true } }, acks: { select: { acknowledgedAt: true, openedAt: true, sentAt: true } } } });
}

export const waitingAcks = (db: Db, ctx: Ctx, now: Date): Promise<number> =>
  db.policyAck.count({ where: { acknowledgedAt: null, issue: { closedAt: null, expiresAt: { gt: now }, client: clientScope(ctx) }, employee: employeeScope(ctx) } });

// ── The public acknowledgement page ──────────────────────────────────────────

export type PublicAck =
  | {
    ok: true; ackId: string; firstName: string; clientName: string; title: string; kind: "policy" | "handbook"; version: number; effectiveFrom: Date; expiresAt: Date;
    acknowledgedAt: Date | null; ackName: string | null; reviewed: boolean;
    consultancy: { id: string; name: string; plan: Plan; logoKey: string | null; logoUpdatedAt: Date | null; brandColor: string | null };
  }
  | { ok: false; reason: "invalid" | "expired" | "withdrawn" };

async function loadAck(db: Db, token: string, now: Date) {
  if (!token || token.length > 200) return { reason: "invalid" as const };
  const a = await db.policyAck.findUnique({
    where: { tokenHash: hashToken(token) },
    include: {
      employee: { select: { id: true, name: true, status: true, client: { select: { id: true, name: true, consultancy: { select: { id: true, name: true, plan: true, logoKey: true, logoUpdatedAt: true, brandColor: true } } } } } },
      issue: { include: { policyVersion: { include: { policy: { select: { title: true } } } }, handbookVersion: { include: { handbook: { select: { title: true } } } } } },
    },
  });
  if (!a) return { reason: "invalid" as const };
  if (a.issue.closedAt || a.employee.status === "EXITED") return { reason: "withdrawn" as const };
  if (a.issue.expiresAt.getTime() <= now.getTime()) return { reason: "expired" as const };
  return { a };
}

export async function lookupAck(db: Db, token: string, now = new Date(), markOpened = true): Promise<PublicAck> {
  const r = await loadAck(db, token, now);
  if (!("a" in r) || !r.a) return { ok: false, reason: (r as { reason: "invalid" | "expired" | "withdrawn" }).reason };
  const a = r.a;
  const pv = a.issue.policyVersion, hv = a.issue.handbookVersion;
  if (!pv && !hv) return { ok: false, reason: "invalid" };
  if (markOpened && !a.openedAt) await db.policyAck.update({ where: { id: a.id }, data: { openedAt: now } });
  const { consultancy, ...client } = a.employee.client;
  return {
    ok: true, ackId: a.id, firstName: a.employee.name.split(/\s+/)[0] ?? a.employee.name, clientName: client.name, title: a.issue.title, kind: pv ? "policy" : "handbook",
    version: pv ? pv.version : hv!.version, effectiveFrom: pv ? pv.effectiveFrom : hv!.effectiveFrom, expiresAt: a.issue.expiresAt, acknowledgedAt: a.acknowledgedAt, ackName: a.ackName,
    reviewed: pv ? !!pv.reviewedOn : hv!.allReviewed, consultancy,
  };
}

/** The person confirms they have read it. Doing it twice changes nothing. */
export async function acknowledge(db: Db, token: string, rawName: string, confirmed: boolean, now = new Date()): Promise<Result<{ at: Date }>> {
  const r = await loadAck(db, token, now);
  if (!("a" in r) || !r.a) return { ok: false, error: (r as { reason: string }).reason === "expired" ? "This link has expired. Ask your HR contact for a new one." : "This link is not available." };
  if (r.a.acknowledgedAt) return { ok: true, at: r.a.acknowledgedAt };
  if (!confirmed) return { ok: false, error: "Tick the box to say you have read and understood it" };
  const n = checkAckName(rawName);
  if (!n.ok) return n;
  const claimed = await db.policyAck.updateMany({ where: { id: r.a.id, acknowledgedAt: null }, data: { acknowledgedAt: now, ackName: n.name, openedAt: r.a.openedAt ?? now } });
  if (claimed.count !== 1) return { ok: true, at: now };
  return { ok: true, at: now };
}

/** The PDF behind a link, for the person who holds it. */
export async function ackFile(db: Db, token: string, now = new Date()): Promise<{ name: string; bytes: Buffer; consultancyId: string } | null> {
  const r = await loadAck(db, token, now);
  if (!("a" in r) || !r.a) return null;
  const v = r.a.issue.policyVersion ?? r.a.issue.handbookVersion;
  if (!v) return null;
  const bytes = await getStore().get(v.fileKey).catch(() => null);
  if (!bytes) return null;
  if (!r.a.openedAt) await db.policyAck.update({ where: { id: r.a.id }, data: { openedAt: now } });
  return { name: v.fileName, bytes, consultancyId: r.a.employee.client.consultancy.id };
}

// ── POSH (T18.6) ─────────────────────────────────────────────────────────────

export async function poshFor(db: Db, ctx: Ctx, clientId: string, now = new Date()) {
  const client = await getClientFor(ctx, clientId);
  if (!client) return null;
  const today = istToday(now);
  const [committee, reports, headcount] = await Promise.all([
    db.poshCommittee.findUnique({ where: { clientId } }),
    db.poshReport.findMany({ where: { clientId }, orderBy: { year: "desc" } }),
    db.employee.count({ where: { clientId, status: { in: [...STAFF_STATUSES] } } }),
  ]);
  const members = readMembers(committee?.members);
  return {
    client, committee, members, reports, headcount,
    notes: poshCheck(members, today, headcount),
    due: committee || headcount >= 10 ? reportDue(today, reports.map((r) => r.year), committee?.formedOn ?? null) : null,
  };
}

export async function savePosh(db: Db, ctx: Ctx, clientId: string, membersText: string, formedOnRaw: string, now = new Date()): Promise<Result> {
  if (!(await getClientFor(ctx, clientId))) return { ok: false, error: "Client not found" };
  const m = parseMembers(membersText);
  if (!m.ok) return m;
  const formed = parseDateInput(formedOnRaw);
  if (formed === "invalid") return { ok: false, error: "Enter the date the committee was formed as a date" };
  if (formed && formed.getTime() > istToday(now).getTime()) return { ok: false, error: "The committee cannot have been formed in the future" };
  const data = { members: m.members as never, formedOn: formed, updatedById: ctx.userId };
  await db.poshCommittee.upsert({ where: { clientId }, create: { clientId, ...data }, update: data });
  return { ok: true };
}

export async function fileReport(db: Db, ctx: Ctx, clientId: string, yearRaw: string, filedOnRaw: string, note: string, now = new Date()): Promise<Result> {
  if (!(await getClientFor(ctx, clientId))) return { ok: false, error: "Client not found" };
  const today = istToday(now);
  const year = Number(yearRaw);
  if (!Number.isInteger(year) || year < today.getUTCFullYear() - 5 || year > today.getUTCFullYear()) return { ok: false, error: "Choose the calendar year the report covers" };
  const filed = parseDateInput(filedOnRaw);
  if (!filed || filed === "invalid") return { ok: false, error: "Enter the date the report was filed" };
  if (filed.getTime() > today.getTime()) return { ok: false, error: "The filing date cannot be in the future" };
  const data = { filedOn: filed, note: note.replace(/\s+/g, " ").trim().slice(0, 300) || null, filedById: ctx.userId };
  await db.poshReport.upsert({ where: { clientId_year: { clientId, year } }, create: { clientId, year, ...data }, update: data });
  return { ok: true };
}

export async function unfileReport(db: Db, ctx: Ctx, clientId: string, year: number): Promise<Result> {
  if (!(await getClientFor(ctx, clientId))) return { ok: false, error: "Client not found" };
  await db.poshReport.deleteMany({ where: { clientId, year } });
  return { ok: true };
}

/** One line per client with employees, for the POSH overview. */
export async function poshOverview(db: Db, ctx: Ctx, now = new Date()) {
  const clients = await db.client.findMany({ where: { ...clientScope(ctx), active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const out = [];
  for (const c of clients) {
    const p = await poshFor(db, ctx, c.id, now);
    if (p) out.push({ id: c.id, name: c.name, headcount: p.headcount, members: p.members.length, problems: p.notes.filter((n) => n.level === "problem").length, due: p.due, hasCommittee: !!p.committee });
  }
  return out;
}

export { defaultValues };
