// The client portal's database side (T27): the home overview, files from clients, approvals, invoices and notification preferences.
// Client-side functions take a client user's context and read only that user's own company; staff-side ones go through the client scope.
import { randomBytes } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { clientScope, getClientFor, type Ctx } from "@/lib/auth/context";
import { isFeatureOn } from "@/lib/features/server";
import type { FeatureKey } from "@/lib/features/registry";
import { balanceOf } from "@/lib/invoicing/rules";
import { settlementOf } from "@/lib/invoicing/service";
import { queueSafely } from "@/lib/notify";
import { clientDecision } from "@/lib/services/offer";
import { getStore } from "@/lib/storage";
import type { Result } from "@/lib/tasks/service";
import { istToday } from "@/lib/time";
import {
  DEFAULT_PREFS, actionItems, approvalHref, checkApprovalRequest, checkDecision, checkPrefs, checkUpload, dueState, uploadKey, APPROVAL_KINDS, UPLOAD_CATEGORIES, type ActionItem, type ApprovalKind, type PrefInput,
} from "./rules";

type Db = PrismaClient;
export type ClientCtx = Ctx & { clientId: string };

/** Which portal features are on for this client. */
export async function portalFeatures(ctx: ClientCtx) {
  const on = (k: FeatureKey) => isFeatureOn(k, ctx.consultancyId, ctx.plan, ctx.clientId);
  const [portal, requisitions, invoicing, reports, vault, uploads, approvals] = await Promise.all([on("client_portal"), on("requisition_tracker"), on("invoicing"), on("analytics"), on("document_vault"), on("portal_uploads"), on("portal_approvals")]);
  return { portal, requisitions, invoicing: portal && invoicing, reports: portal && reports, documents: portal && vault, uploads: portal && uploads, approvals: portal && approvals };
}
export type PortalFeatures = Awaited<ReturnType<typeof portalFeatures>>;

/** The people to tell when a client does something: the consultants assigned to the client, and the admins. */
async function team(db: Db, consultancyId: string, clientId: string): Promise<string[]> {
  const [assigned, admins] = await Promise.all([
    db.clientAssignment.findMany({ where: { clientId, user: { active: true } }, select: { userId: true } }),
    db.user.findMany({ where: { consultancyId, role: "ADMIN", active: true }, select: { id: true } }),
  ]);
  return [...new Set([...assigned.map((a) => a.userId), ...admins.map((a) => a.id)])];
}

async function tellTeam(db: Db, ctx: ClientCtx, title: string, body: string, href: string, key: string, except: string | null = null): Promise<void> {
  for (const id of (await team(db, ctx.consultancyId, ctx.clientId)).filter((t) => t !== except)) await queueSafely({ consultancyId: ctx.consultancyId, plan: ctx.plan, clientId: ctx.clientId, channel: "IN_APP", to: id, template: "hr_reminder", payload: { title, body, href }, dedupeKey: `${key}:${id}` });
}

// ---- home (T27.1) ----------------------------------------------------------------------------------------------------------

export interface PortalInvoice { id: string; number: string; status: string; issueDate: Date; dueDate: Date; totalPaise: number; balancePaise: number; state: ReturnType<typeof dueState>; shareToken: string | null; payLink: string | null }

export async function portalInvoices(db: Db, ctx: ClientCtx, now: Date = new Date()): Promise<PortalInvoice[]> {
  const rows = await db.invoice.findMany({
    where: { clientId: ctx.clientId, consultancyId: ctx.consultancyId, status: { not: "DRAFT" } },
    orderBy: { issueDate: "desc" }, take: 100,
    select: { id: true, number: true, status: true, issueDate: true, dueDate: true, totalPaise: true, tdsPaise: true, shareToken: true, paymentLinkUrl: true, payments: { select: { amountPaise: true } }, creditNotes: { select: { totalPaise: true } } },
  });
  const today = istToday(now);
  return rows.map((r) => {
    const balancePaise = r.status === "VOID" ? 0 : balanceOf(settlementOf(r));
    return { id: r.id, number: r.number, status: r.status, issueDate: r.issueDate, dueDate: r.dueDate, totalPaise: r.totalPaise, balancePaise, state: dueState({ balancePaise, dueDate: r.dueDate }, today), shareToken: r.shareToken, payLink: balancePaise > 0 ? r.paymentLinkUrl : null };
  });
}

export interface Overview {
  actions: ActionItem[];
  openRequisitions: number;
  interviews: Array<{ id: string; at: Date; candidate: string; role: string; mode: string | null; location: string | null }>;
  invoicesDue: PortalInvoice[];
  recentUploads: number;
  latestReport: { period: string; shareToken: string } | null;
}

export async function overview(db: Db, ctx: ClientCtx, f: PortalFeatures, now: Date = new Date()): Promise<Overview> {
  const own = { clientId: ctx.clientId, consultancyId: ctx.consultancyId };
  const [toReview, firstToReview, openRequisitions, interviews, invoices, pendingApprovals, recentUploads, latestReport] = await Promise.all([
    f.requisitions ? db.profile.count({ where: { stage: "SUBMITTED", requisition: { ...own, status: "OPEN" } } }) : 0,
    f.requisitions ? db.requisition.findFirst({ where: { ...own, status: "OPEN", profiles: { some: { stage: "SUBMITTED" } } }, orderBy: { createdAt: "asc" }, select: { id: true } }) : null,
    f.requisitions ? db.requisition.count({ where: { ...own, status: "OPEN" } }) : 0,
    f.requisitions ? db.interview.findMany({ where: { scheduledAt: { gte: now }, profile: { requisition: own } }, orderBy: { scheduledAt: "asc" }, take: 5, select: { id: true, scheduledAt: true, mode: true, location: true, profile: { select: { name: true, requisition: { select: { title: true } } } } } }) : [],
    f.invoicing ? portalInvoices(db, ctx, now) : [],
    f.approvals ? db.approval.count({ where: { ...own, status: "PENDING" } }) : 0,
    f.uploads ? db.clientUpload.count({ where: { ...own, createdAt: { gte: new Date(now.getTime() - 30 * 86_400_000) } } }) : 0,
    f.reports ? db.monthlyReport.findFirst({ where: { ...own, status: "SENT" }, orderBy: { period: "desc" }, select: { period: true, shareToken: true } }) : null,
  ]);
  const open = invoices.filter((i) => i.balancePaise > 0 && i.status !== "VOID");
  const actions = actionItems({
    toReview, approvals: pendingApprovals, overdueInvoices: open.filter((i) => i.state === "overdue").length, dueSoonInvoices: open.filter((i) => i.state === "due_soon").length,
    invoicesOn: f.invoicing, approvalsOn: f.approvals, reviewOn: f.requisitions, reviewHref: firstToReview ? `/portal/requisitions/${firstToReview.id}` : undefined,
  });
  return {
    actions, openRequisitions,
    interviews: interviews.map((i) => ({ id: i.id, at: i.scheduledAt as Date, candidate: i.profile.name, role: i.profile.requisition.title, mode: i.mode, location: i.location })),
    invoicesDue: open.filter((i) => i.state !== "upcoming" || i.dueDate.getTime() - istToday(now).getTime() <= 30 * 86_400_000).sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime()).slice(0, 5),
    recentUploads, latestReport,
  };
}

// ---- files from the client (T27.4) -------------------------------------------------------------------------------------------

export async function submitUpload(db: Db, ctx: ClientCtx, i: { title: string; category: string; note: string; name: string; bytes: Uint8Array | null }): Promise<Result<{ id: string }>> {
  if (!(await portalFeatures(ctx)).uploads) return { ok: false, error: "Sending files is switched off for your account" };
  const c = checkUpload(i);
  if ("error" in c) return { ok: false, error: c.error };
  const id = randomBytes(12).toString("hex");
  const key = uploadKey(ctx.consultancyId, ctx.clientId, id, c.kind.ext);
  await getStore().put(key, Buffer.from(i.bytes!), c.kind.contentType);
  const row = await db.clientUpload.create({ data: { id, consultancyId: ctx.consultancyId, clientId: ctx.clientId, category: i.category, title: c.title, note: i.note.trim() || null, fileKey: key, fileName: c.fileName, contentType: c.kind.contentType, size: i.bytes!.length, uploadedById: ctx.userId } });
  const client = await db.client.findUnique({ where: { id: ctx.clientId }, select: { name: true } });
  await tellTeam(db, ctx, `${client?.name ?? "A client"} sent a file: ${row.title}`, UPLOAD_CATEGORIES[i.category as keyof typeof UPLOAD_CATEGORIES], "/app/portal/uploads", `upload:${row.id}`);
  return { ok: true, id: row.id };
}

export const myUploads = (db: Db, ctx: ClientCtx) => db.clientUpload.findMany({ where: { clientId: ctx.clientId, consultancyId: ctx.consultancyId }, orderBy: { createdAt: "desc" }, take: 100, select: { id: true, category: true, title: true, note: true, fileName: true, size: true, createdAt: true, seenAt: true } });

export const staffUploads = (db: Db, ctx: Ctx) => db.clientUpload.findMany({ where: { consultancyId: ctx.consultancyId, client: clientScope(ctx) }, orderBy: { createdAt: "desc" }, take: 200, include: { client: { select: { id: true, name: true } } } });

export async function markUploadSeen(db: Db, ctx: Ctx, id: string): Promise<Result> {
  const u = await db.clientUpload.findFirst({ where: { id, consultancyId: ctx.consultancyId, client: clientScope(ctx) }, select: { id: true } });
  if (!u) return { ok: false, error: "File not found" };
  await db.clientUpload.update({ where: { id }, data: { seenAt: new Date(), seenById: ctx.userId } });
  return { ok: true };
}

/** A stored file for whoever is asking: staff of an assigned client, or the client user who belongs to that company. Null if they may not have it. */
export async function uploadFor(db: Db, ctx: Ctx, id: string) {
  const where = ctx.role === "CLIENT_USER" ? (ctx.clientId ? { id, consultancyId: ctx.consultancyId, clientId: ctx.clientId } : null) : { id, consultancyId: ctx.consultancyId, client: clientScope(ctx) };
  return where ? db.clientUpload.findFirst({ where }) : null;
}

// ---- approvals (T27.5) -------------------------------------------------------------------------------------------------------

export async function requestApproval(db: Db, ctx: Ctx, clientId: string, i: { kind: string; title: string; details: string; dueOn: Date | null | "invalid"; linkedType?: string | null; linkedId?: string | null }, now: Date = new Date()): Promise<Result<{ id: string }>> {
  const client = await getClientFor(ctx, clientId);
  if (!client) return { ok: false, error: "Client not found" };
  if (!(await isFeatureOn("portal_approvals", ctx.consultancyId, ctx.plan, clientId)) || !(await isFeatureOn("client_portal", ctx.consultancyId, ctx.plan, clientId))) return { ok: false, error: "Approvals are switched off for this client" };
  const bad = checkApprovalRequest({ ...i, today: istToday(now) });
  if (bad) return { ok: false, error: bad };
  const kind = i.kind as ApprovalKind;
  let linkedType: string | null = null, linkedId: string | null = null;
  if (i.linkedType && i.linkedId) {
    if (i.linkedType === "INVOICE" && !(await db.invoice.findFirst({ where: { id: i.linkedId, clientId, consultancyId: ctx.consultancyId, status: { not: "DRAFT" } }, select: { id: true } }))) return { ok: false, error: "That invoice is not one of this client's sent invoices" };
    linkedType = i.linkedType; linkedId = i.linkedId;
  }
  const a = await db.approval.create({ data: { consultancyId: ctx.consultancyId, clientId, kind, title: i.title.trim(), details: i.details.trim() || null, dueOn: i.dueOn === "invalid" ? null : i.dueOn, linkedType, linkedId, requestedById: ctx.userId } });
  const users = await db.user.findMany({ where: { clientId, consultancyId: ctx.consultancyId, active: true }, select: { id: true, email: true } });
  for (const u of users) {
    const payload = { title: `Please approve: ${a.title}`, body: `${ctx.consultancyName} has asked for your ${APPROVAL_KINDS[kind].toLowerCase()} approval.`, href: "/portal/approvals" };
    await queueSafely({ consultancyId: ctx.consultancyId, plan: ctx.plan, clientId, channel: "IN_APP", to: u.id, template: "hr_reminder", payload, dedupeKey: `approval:${a.id}:app:${u.id}` }, now);
    await queueSafely({ consultancyId: ctx.consultancyId, plan: ctx.plan, clientId, channel: "EMAIL", to: u.email, template: "hr_reminder", payload, dedupeKey: `approval:${a.id}:mail:${u.id}` }, now);
  }
  return { ok: true, id: a.id };
}

export async function cancelApproval(db: Db, ctx: Ctx, id: string): Promise<Result> {
  const a = await db.approval.findFirst({ where: { id, consultancyId: ctx.consultancyId, client: clientScope(ctx) }, select: { status: true } });
  if (!a) return { ok: false, error: "Request not found" };
  if (a.status !== "PENDING") return { ok: false, error: "It has already been answered" };
  const done = await db.approval.updateMany({ where: { id, status: "PENDING" }, data: { status: "CANCELLED" } });
  return done.count === 1 ? { ok: true } : { ok: false, error: "It has already been answered" };
}

export const staffApprovals = (db: Db, ctx: Ctx) => db.approval.findMany({ where: { consultancyId: ctx.consultancyId, client: clientScope(ctx) }, orderBy: [{ createdAt: "desc" }], take: 200, include: { client: { select: { id: true, name: true } } } });

export const myApprovals = (db: Db, ctx: ClientCtx) => db.approval.findMany({ where: { clientId: ctx.clientId, consultancyId: ctx.consultancyId, status: { not: "CANCELLED" } }, orderBy: { createdAt: "desc" }, take: 100 });

/** A client user answers a request. Once answered it cannot be answered again; a changed request is made as a new one. */
export async function decideApproval(db: Db, ctx: ClientCtx, id: string, decision: string, comment: string, now: Date = new Date()): Promise<Result> {
  if (!(await portalFeatures(ctx)).approvals) return { ok: false, error: "Approvals are switched off for your account" };
  const bad = checkDecision(decision, comment);
  if (bad) return { ok: false, error: bad };
  const a = await db.approval.findFirst({ where: { id, clientId: ctx.clientId, consultancyId: ctx.consultancyId } });
  if (!a) return { ok: false, error: "Request not found" };
  if (a.status !== "PENDING") return { ok: false, error: a.status === "CANCELLED" ? "This request was withdrawn" : "This request has already been answered" };
  // An offer is answered through the offer itself, so the offer and this request always agree. The offer code tells the team once.
  if (a.linkedType === "OFFER" && a.linkedId) {
    const res = await clientDecision({ consultancyId: ctx.consultancyId, plan: ctx.plan, userId: ctx.userId, name: ctx.name }, ctx.clientId, a.linkedId, decision === "APPROVED" ? "approve" : "changes", comment);
    return res.ok ? { ok: true } : res;
  }
  const claimed = await db.approval.updateMany({ where: { id, status: "PENDING" }, data: { status: decision, decidedById: ctx.userId, decidedAt: now, decisionComment: comment.trim() || null } });
  if (claimed.count !== 1) return { ok: false, error: "This request has already been answered" };
  const word = decision === "APPROVED" ? "approved" : "asked for changes to";
  if (a.requestedById) {
    await queueSafely({ consultancyId: ctx.consultancyId, plan: ctx.plan, clientId: ctx.clientId, channel: "IN_APP", to: a.requestedById, template: "hr_reminder", payload: { title: `${ctx.name} ${word} "${a.title}"`, body: comment.trim() ? `"${comment.trim().slice(0, 200)}"` : "", href: "/app/portal" }, dedupeKey: `approval-decided:${id}:${a.requestedById}` }, now);
  }
  await tellTeam(db, ctx, `${ctx.name} ${word} "${a.title}"`, comment.trim().slice(0, 200), "/app/portal", `approval-decided-team:${id}`, a.requestedById);
  return { ok: true };
}

export const approvalLink = (a: { linkedType: string | null; linkedId: string | null }): string | null => approvalHref(a.linkedType, a.linkedId);

// ---- preferences (T27.7) ------------------------------------------------------------------------------------------------------

export async function getPrefs(db: Db, userId: string): Promise<PrefInput> {
  const p = await db.notificationPref.findUnique({ where: { userId } });
  return p ? { emailOn: p.emailOn, whatsappOn: p.whatsappOn, inAppOn: p.inAppOn, quietStart: p.quietStart, quietEnd: p.quietEnd, mutedTemplates: p.mutedTemplates } : { ...DEFAULT_PREFS };
}

export async function savePrefs(db: Db, userId: string, i: PrefInput): Promise<Result> {
  const bad = checkPrefs(i);
  if (bad) return { ok: false, error: bad };
  const data = { emailOn: i.emailOn, whatsappOn: i.whatsappOn, inAppOn: i.inAppOn, quietStart: i.quietStart, quietEnd: i.quietEnd, mutedTemplates: [...new Set(i.mutedTemplates)].slice(0, 50) };
  await db.notificationPref.upsert({ where: { userId }, create: { userId, ...data }, update: data });
  return { ok: true };
}

