// The monthly branded report (T24), database side. A report is compiled from the client's records, kept as a draft the admin can read and
// annotate, and sent on the chosen day by email and WhatsApp (each with a secret link) and saved in the client's portal.
import { randomBytes } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { clientScope, getClientFor, type Ctx } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { emailBaseUrl } from "@/lib/email/base-url";
import { isFeatureOn } from "@/lib/features/server";
import { add, emptyTally, onTimeRate, outcomeOf } from "@/lib/compliance/tracking";
import { balanceOf } from "@/lib/invoicing/rules";
import { settlementOf } from "@/lib/invoicing/service";
import { queueSafely } from "@/lib/notify";
import { toWhatsAppNumber } from "@/lib/whatsapp/phone";
import type { Result } from "@/lib/tasks/service";
import { istToday } from "@/lib/time";
import { checkNote, checkPlan, cleanNote, emptyReport, isPeriod, monthLabel, noticeBody, parseEmails, periodBounds, type FilingItem, type ReportData } from "./rules";

type Db = PrismaClient;

const newToken = (): string => randomBytes(24).toString("base64url");
const iso = (d: Date): string => d.toISOString();

// ---- compiling ----------------------------------------------------------------------------------------------------------

/** Compiles one client's numbers for a month. A section appears only when its module is switched on for that client. */
export async function compileData(db: Db, consultancyId: string, clientId: string, period: string, now: Date = new Date()): Promise<ReportData | null> {
  const client = await db.client.findFirst({ where: { id: clientId, consultancyId }, select: { id: true, name: true, consultancy: { select: { plan: true } } } });
  if (!client) return null;
  const plan = client.consultancy.plan;
  const on = (k: Parameters<typeof isFeatureOn>[0]) => isFeatureOn(k, consultancyId, plan, clientId);
  const [compOn, hireOn, invOn, hrOn] = await Promise.all([on("compliance_calendar"), on("requisition_tracker"), on("invoicing"), on("staff_profiles")]);
  const { from, to } = periodBounds(period);
  const today = istToday(now);
  const data = emptyReport(period, client.name, now);

  if (compOn) {
    const tasks = await db.task.findMany({ where: { clientId, consultancyId, complianceKind: { not: null }, dueDate: { gte: from, lt: to } }, select: { title: true, status: true, dueDate: true, filedOn: true, completedAt: true }, orderBy: { dueDate: "asc" }, take: 500 });
    const tally = emptyTally();
    const items: FilingItem[] = [];
    for (const t of tasks) {
      const o = outcomeOf(t, today);
      add(tally, o.outcome);
      if (o.outcome === "late" || o.outcome === "overdue") items.push({ title: t.title, dueOn: iso(t.dueDate), outcome: o.outcome, daysLate: o.daysLate });
    }
    data.compliance = { onTime: tally.onTime, late: tally.late, overdue: tally.overdue, open: tally.open, ratePct: onTimeRate(tally), late_items: items };
  }

  if (hireOn) {
    const [raised, openNow, submitted, pendingReview, joinedEvents] = await Promise.all([
      db.requisition.count({ where: { clientId, createdAt: { gte: from, lt: to } } }),
      db.requisition.count({ where: { clientId, status: "OPEN" } }),
      db.profile.count({ where: { requisition: { clientId }, submittedAt: { gte: from, lt: to } } }),
      db.profile.count({ where: { requisition: { clientId, status: "OPEN" }, stage: "SUBMITTED" } }),
      db.profileEvent.findMany({ where: { toStage: "JOINED", at: { gte: from, lt: to }, profile: { requisition: { clientId } } }, select: { at: true, profile: { select: { name: true, requisition: { select: { title: true } } } } }, orderBy: { at: "asc" }, take: 50 }),
    ]);
    data.hiring = { raised, openNow, submitted, pendingReview, placed: joinedEvents.length, placements: joinedEvents.map((e) => ({ name: e.profile.name, role: e.profile.requisition.title, on: iso(e.at) })) };
    if (pendingReview > 0) data.pending.push(`${pendingReview} candidate profile${pendingReview === 1 ? " is" : "s are"} waiting for your review.`);
  }

  if (invOn) {
    const [issued, payments, open] = await Promise.all([
      db.invoice.findMany({ where: { clientId, consultancyId, status: { notIn: ["DRAFT", "VOID"] }, issueDate: { gte: from, lt: to } }, select: { number: true, status: true, dueDate: true, totalPaise: true }, orderBy: { issueDate: "asc" }, take: 50 }),
      db.payment.findMany({ where: { invoice: { clientId, consultancyId }, paidAt: { gte: from, lt: to } }, select: { amountPaise: true }, take: 500 }),
      db.invoice.findMany({ where: { clientId, consultancyId, status: { in: ["SENT", "PARTIALLY_PAID"] } }, select: { dueDate: true, totalPaise: true, tdsPaise: true, payments: { select: { amountPaise: true } }, creditNotes: { select: { totalPaise: true } } }, take: 500 }),
    ]);
    const bal = open.map((i) => ({ due: i.dueDate, owed: balanceOf(settlementOf(i)) }));
    const overdue = bal.filter((b) => b.due < today && b.owed > 0);
    data.billing = {
      issuedCount: issued.length, issuedTotalPaise: issued.reduce((n, i) => n + i.totalPaise, 0), paidInMonthPaise: payments.reduce((n, p) => n + p.amountPaise, 0),
      outstandingPaise: bal.reduce((n, b) => n + b.owed, 0), overduePaise: overdue.reduce((n, b) => n + b.owed, 0), overdueCount: overdue.length,
      invoices: issued.map((i) => ({ number: i.number, totalPaise: i.totalPaise, status: i.status, dueOn: iso(i.dueDate) })),
    };
    if (overdue.length) data.pending.push(`${overdue.length} invoice${overdue.length === 1 ? " is" : "s are"} overdue.`);
  }

  if (hrOn) {
    const emps = await db.employee.findMany({ where: { clientId, archivedAt: null }, select: { joinedOn: true, exitedOn: true }, take: 20000 });
    const t = (d: Date | null) => (d ? d.getTime() : null);
    data.people = {
      headcount: emps.filter((e) => (t(e.joinedOn) === null || t(e.joinedOn)! < to.getTime()) && (t(e.exitedOn) === null || t(e.exitedOn)! >= to.getTime())).length,
      joiners: emps.filter((e) => t(e.joinedOn) !== null && t(e.joinedOn)! >= from.getTime() && t(e.joinedOn)! < to.getTime()).length,
      leavers: emps.filter((e) => t(e.exitedOn) !== null && t(e.exitedOn)! >= from.getTime() && t(e.exitedOn)! < to.getTime()).length,
    };
  }

  if (compOn) {
    const overdueTasks = await db.task.count({ where: { clientId, consultancyId, complianceKind: { not: null }, status: { not: "DONE" }, dueDate: { lt: today } } });
    if (overdueTasks > 0) data.pending.push(`${overdueTasks} compliance filing${overdueTasks === 1 ? " is" : "s are"} overdue.`);
  }
  return data;
}

// ---- the report row -------------------------------------------------------------------------------------------------------

export type ReportRow = NonNullable<Awaited<ReturnType<typeof findReport>>>;

export const findReport = (db: Db, ctx: Ctx, id: string) => db.monthlyReport.findFirst({ where: { id, client: clientScope(ctx) }, include: { client: { select: { id: true, name: true } } } });

/** Makes the draft for a month, or refreshes the numbers of the one already there. A report that has been sent is never changed. */
export async function generateReport(db: Db, consultancyId: string, clientId: string, period: string, by: string | null, now: Date = new Date()): Promise<Result<{ id: string; created: boolean; sent: boolean }>> {
  if (!isPeriod(period)) return { ok: false, error: "Pick a month" };
  const existing = await db.monthlyReport.findUnique({ where: { clientId_period: { clientId, period } } });
  if (existing && existing.consultancyId !== consultancyId) return { ok: false, error: "Client not found" };
  if (existing?.status === "SENT") return { ok: true, id: existing.id, created: false, sent: true };
  const data = await compileData(db, consultancyId, clientId, period, now);
  if (!data) return { ok: false, error: "Client not found" };
  if (existing) {
    await db.monthlyReport.update({ where: { id: existing.id }, data: { data: data as object } });
    return { ok: true, id: existing.id, created: false, sent: false };
  }
  const row = await db.monthlyReport.create({ data: { consultancyId, clientId, period, data: data as object, shareToken: newToken(), createdById: by } });
  return { ok: true, id: row.id, created: true, sent: false };
}

/** Staff action: make or refresh the draft for a client the person may see. */
export async function prepareReport(db: Db, ctx: Ctx, clientId: string, period: string): Promise<Result<{ id: string }>> {
  if (!can(ctx.role, "reports.manage")) return { ok: false, error: "Only an admin prepares reports" };
  if (!(await getClientFor(ctx, clientId))) return { ok: false, error: "Client not found" };
  if (!(await isFeatureOn("analytics", ctx.consultancyId, ctx.plan, clientId))) return { ok: false, error: "Reports are switched off for this client" };
  const res = await generateReport(db, ctx.consultancyId, clientId, period, ctx.userId);
  return res.ok ? { ok: true, id: res.id } : res;
}

export async function saveNote(db: Db, ctx: Ctx, id: string, raw: string): Promise<Result> {
  if (!can(ctx.role, "reports.manage")) return { ok: false, error: "Only an admin edits a report" };
  const r = await findReport(db, ctx, id);
  if (!r) return { ok: false, error: "Report not found" };
  if (r.status === "SENT") return { ok: false, error: "This report has been sent and can no longer be changed" };
  const note = cleanNote(raw);
  const bad = checkNote(note);
  if (bad) return { ok: false, error: bad };
  await db.monthlyReport.update({ where: { id }, data: { summaryNote: note || null } });
  return { ok: true };
}

// ---- the plan (T24.5) -------------------------------------------------------------------------------------------------------

export interface PlanInput { enabled: boolean; sendDay: number; holdForApproval: boolean; emails: string; whatsapp: string }

export async function savePlan(db: Db, ctx: Ctx, clientId: string, i: PlanInput): Promise<Result> {
  if (!can(ctx.role, "reports.manage")) return { ok: false, error: "Only an admin sets up reports" };
  if (!(await getClientFor(ctx, clientId))) return { ok: false, error: "Client not found" };
  const emails = parseEmails(i.emails);
  const phones = [...new Set(i.whatsapp.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean))];
  const good = phones.map((p) => ({ raw: p, n: toWhatsAppNumber(p) }));
  const whatsapp = [...new Set(good.filter((g) => g.n).map((g) => g.n!))];
  const bad = checkPlan({ sendDay: i.sendDay, emails: emails.ok, whatsapp, enabled: i.enabled, badEmails: emails.bad, badPhones: good.filter((g) => !g.n).map((g) => g.raw) });
  if (bad) return { ok: false, error: bad };
  const data = { enabled: i.enabled, sendDay: i.sendDay, holdForApproval: i.holdForApproval, emails: emails.ok, whatsapp };
  await db.reportPlan.upsert({ where: { clientId }, create: { consultancyId: ctx.consultancyId, clientId, ...data }, update: data });
  return { ok: true };
}

// ---- sending (T24.4) -----------------------------------------------------------------------------------------------------------

export interface SendSummary { email: number; whatsapp: number; portal: number; warnings: string[] }

/** Sends a report: freezes the numbers as of now, then queues the email, the WhatsApp message and the notice for the client's portal users. Sending twice does nothing. */
export async function sendReportNow(db: Db, consultancyId: string, id: string, by: string | null, now: Date = new Date()): Promise<Result<SendSummary>> {
  const r = await db.monthlyReport.findFirst({ where: { id, consultancyId }, include: { client: { select: { id: true, name: true, consultancy: { select: { name: true, plan: true } }, reportPlan: true, portalUsers: { where: { active: true }, select: { id: true } } } } } });
  if (!r) return { ok: false, error: "Report not found" };
  if (r.status === "SENT") return { ok: false, error: "This report was already sent" };
  const fresh = await compileData(db, consultancyId, r.clientId, r.period, now);
  if (!fresh) return { ok: false, error: "Client not found" };
  const plan = r.client.reportPlan;
  const emails = plan?.emails ?? [], phones = plan?.whatsapp ?? [];
  const base = await emailBaseUrl();
  const claimed = await db.monthlyReport.updateMany({ where: { id, status: "DRAFT" }, data: { status: "SENT", sentAt: now, sentById: by, data: fresh as object, sentTo: { emails, whatsapp: phones } } });
  if (claimed.count !== 1) return { ok: false, error: "This report was already sent" };

  const out: SendSummary = { email: 0, whatsapp: 0, portal: 0, warnings: [] };
  const co = r.client.consultancy;
  const month = monthLabel(r.period);
  const link = `/r/${r.shareToken}`;
  const common = { consultancyId, plan: co.plan, clientId: r.clientId };
  for (const e of emails) {
    const q = await queueSafely({ ...common, channel: "EMAIL", to: e, template: "monthly_report", payload: { title: `${month} report for ${r.client.name}`, body: noticeBody(r.client.name, r.period), href: link }, dedupeKey: `report:${id}:email:${e}` }, now);
    if (q === "queued") out.email++;
  }
  if (phones.length && !base) out.warnings.push("WhatsApp was not sent: the site address is not set (APP_URL), so there is no link to put in the message.");
  else for (const p of phones) {
    const q = await queueSafely({ ...common, channel: "WHATSAPP", to: p, template: "monthly_report", payload: { consultancy: co.name, month, client: r.client.name, link: `${base}${link}` }, dedupeKey: `report:${id}:wa:${p}` }, now);
    if (q === "queued") out.whatsapp++; else if (q === "skipped") out.warnings.push("WhatsApp reminders are switched off for this client, so the message was not sent.");
  }
  for (const u of r.client.portalUsers) {
    const q = await queueSafely({ ...common, channel: "IN_APP", to: u.id, template: "monthly_report", payload: { title: `Your ${month} report is ready`, body: noticeBody(r.client.name, r.period), href: "/portal/reports" }, dedupeKey: `report:${id}:inapp:${u.id}` }, now);
    if (q === "queued") out.portal++;
  }
  if (plan) await db.reportPlan.update({ where: { clientId: r.clientId }, data: { lastPeriod: r.period } });
  return { ok: true, ...out };
}

export async function sendReport(db: Db, ctx: Ctx, id: string): Promise<Result<SendSummary>> {
  if (!can(ctx.role, "reports.manage")) return { ok: false, error: "Only an admin sends reports" };
  const r = await findReport(db, ctx, id);
  if (!r) return { ok: false, error: "Report not found" };
  if (!(await isFeatureOn("analytics", ctx.consultancyId, ctx.plan, r.clientId))) return { ok: false, error: "Reports are switched off for this client" };
  return sendReportNow(db, ctx.consultancyId, id, ctx.userId);
}

// ---- history and reading (T24.6) ---------------------------------------------------------------------------------------------

export async function history(db: Db, ctx: Ctx, clientId?: string | null) {
  return db.monthlyReport.findMany({ where: { client: { ...clientScope(ctx), ...(clientId ? { id: clientId } : {}) } }, orderBy: [{ period: "desc" }, { createdAt: "desc" }], take: 200, include: { client: { select: { id: true, name: true } } } });
}

/** What the client's own people may read: sent reports for their company, newest first. */
export async function portalReports(db: Db, consultancyId: string, clientId: string) {
  return db.monthlyReport.findMany({ where: { consultancyId, clientId, status: "SENT" }, orderBy: { period: "desc" }, take: 60, select: { id: true, period: true, sentAt: true, summaryNote: true, shareToken: true } });
}

/** The report behind a secret link. A draft is never shown. */
export async function loadByToken(db: Db, token: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const r = await db.monthlyReport.findUnique({ where: { shareToken: token }, include: { client: { select: { id: true, name: true, consultancy: true } } } });
  if (!r || r.status !== "SENT") return null;
  if (!(await isFeatureOn("analytics", r.consultancyId, r.client.consultancy.plan, r.clientId))) return null;
  return r;
}

