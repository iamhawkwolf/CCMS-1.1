// Invoicing, database side (T22): fee plans, drafting from a plan or from tracked time, sending, payments and receipts, TDS, credit
// notes and cancellations, and the Razorpay link. Every staff query goes through invoiceWhere(), which carries the client scope.
import { randomBytes } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { clientScope, getClientFor, type Ctx } from "@/lib/auth/context";
import { formatRupees } from "@/lib/billing/gst";
import { emailBaseUrl } from "@/lib/email/base-url";
import { queueSafely } from "@/lib/notify";
import { formatDate } from "@/lib/time";
import type { Result } from "@/lib/tasks/service";
import {
  RAZORPAY_MISSING, balanceOf, checkCredit, checkLine, checkPlan, checkTds, documentNumber, invoiceTotals, paymentLinkRequest, planLines, planSourceKey, razorpayConfig, statusAfter, timeBlocks,
  type DraftLine, type FeeModelName, type PaidEvent, type PlanLike, type Settlement,
} from "./rules";

type Db = PrismaClient;
type Tx = Prisma.TransactionClient;
const P2002 = (e: unknown): boolean => typeof e === "object" && e !== null && (e as { code?: string }).code === "P2002";

export const invoiceWhere = (ctx: Ctx, extra: Prisma.InvoiceWhereInput = {}): Prisma.InvoiceWhereInput => ({ consultancyId: ctx.consultancyId, client: clientScope(ctx), ...extra });

const include = {
  client: true,
  lines: { orderBy: { id: "asc" as const } },
  payments: { orderBy: { paidAt: "asc" as const }, include: { receipt: true } },
  receipts: { orderBy: { issuedAt: "asc" as const } },
  creditNotes: { orderBy: { issueDate: "asc" as const } },
  consultancy: true,
} satisfies Prisma.InvoiceInclude;
export type InvoiceFull = Prisma.InvoiceGetPayload<{ include: typeof include }>;

export const loadInvoice = (db: Db, ctx: Ctx, id: string): Promise<InvoiceFull | null> => db.invoice.findFirst({ where: invoiceWhere(ctx, { id }), include });

export const settlementOf = (i: { totalPaise: number; tdsPaise: number; payments: ReadonlyArray<{ amountPaise: number }>; creditNotes: ReadonlyArray<{ totalPaise: number }> }): Settlement => ({
  totalPaise: i.totalPaise,
  tdsPaise: i.tdsPaise,
  paidPaise: i.payments.reduce((a, p) => a + p.amountPaise, 0),
  creditedPaise: i.creditNotes.reduce((a, c) => a + c.totalPaise, 0),
});

const token = (): string => randomBytes(24).toString("base64url");

// ---- creating invoices ------------------------------------------------------------------------------------------

export interface NewInvoice {
  consultancyId: string;
  clientId: string;
  feeModel: FeeModelName;
  lines: DraftLine[];
  dueDays: number;
  issue?: Date;
  sourceKey?: string | null;
  notes?: string | null;
}

/** Takes the next number and writes the invoice with its lines as a draft. Tracked time on its lines is claimed so it cannot be billed twice. */
export async function createDraft(db: Db, i: NewInvoice, now: Date = new Date()): Promise<Result<{ id: string; number: string }>> {
  const [client, c] = await Promise.all([
    db.client.findFirst({ where: { id: i.clientId, consultancyId: i.consultancyId }, select: { id: true, state: true } }),
    db.consultancy.findUnique({ where: { id: i.consultancyId }, select: { state: true } }),
  ]);
  if (!client || !c) return { ok: false, error: "Client not found" };
  const issue = i.issue ?? now;
  const gst = invoiceTotals(i.lines, c.state ?? client.state, client.state);
  try {
    const inv = await db.$transaction(async (tx) => {
      // Atomic: two invoices created at once never share a number.
      const cons = await tx.consultancy.update({ where: { id: i.consultancyId }, data: { nextInvoiceNo: { increment: 1 } } });
      const created = await tx.invoice.create({
        data: {
          consultancyId: i.consultancyId,
          clientId: client.id,
          number: documentNumber(cons.invoicePrefix, cons.nextInvoiceNo - 1, issue),
          feeModel: i.feeModel,
          issueDate: issue,
          dueDate: new Date(issue.getTime() + i.dueDays * 86_400_000),
          placeOfSupply: client.state,
          ...gst,
          sourceKey: i.sourceKey ?? null,
          notes: i.notes ?? null,
          lines: { create: i.lines.map((l) => ({ description: l.description, sac: l.sac, quantity: l.quantity, ratePaise: l.ratePaise, amountPaise: l.amountPaise, timeEntryIds: l.timeEntryIds ?? [] })) },
        },
      });
      await claimTime(tx, created.id, i.lines.flatMap((l) => l.timeEntryIds ?? []));
      return created;
    });
    return { ok: true, id: inv.id, number: inv.number };
  } catch (e) {
    if (P2002(e)) return { ok: false, error: "That invoice already exists" };
    if (e instanceof Error && e.message === "TIME_TAKEN") return { ok: false, error: "Some of that tracked time was billed on another invoice a moment ago. Try again." };
    throw e;
  }
}

async function claimTime(tx: Tx, invoiceId: string, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const r = await tx.timeEntry.updateMany({ where: { id: { in: ids }, invoiceId: null }, data: { invoiceId } });
  if (r.count !== ids.length) throw new Error("TIME_TAKEN");
}

const releaseTime = (tx: Tx, ids: string[]) => (ids.length ? tx.timeEntry.updateMany({ where: { id: { in: ids } }, data: { invoiceId: null } }) : Promise.resolve());

/** Totals and GST again from the lines, after one was added or removed. */
async function recompute(tx: Tx, invoiceId: string): Promise<void> {
  const inv = await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId }, include: { lines: true, consultancy: { select: { state: true } } } });
  const gst = invoiceTotals(inv.lines, inv.consultancy.state ?? inv.placeOfSupply, inv.placeOfSupply);
  await tx.invoice.update({ where: { id: invoiceId }, data: gst });
}

async function draftFor(db: Db, ctx: Ctx, id: string) {
  const inv = await db.invoice.findFirst({ where: invoiceWhere(ctx, { id }), select: { id: true, status: true, clientId: true } });
  if (!inv) return { error: "Invoice not found" };
  if (inv.status !== "DRAFT") return { error: "Only a draft can be changed. Issue a credit note to correct an invoice that has been sent." };
  return { inv };
}

export async function addLine(db: Db, ctx: Ctx, invoiceId: string, i: { description: string; quantity: number; ratePaise: number; sac: string }): Promise<Result> {
  const d = await draftFor(db, ctx, invoiceId);
  if ("error" in d) return { ok: false, error: d.error as string };
  const bad = checkLine(i);
  if (bad) return { ok: false, error: bad };
  if (!/^\d{4,8}$/.test(i.sac.trim())) return { ok: false, error: "The SAC code is 4 to 8 digits" };
  await db.$transaction(async (tx) => {
    await tx.invoiceLine.create({ data: { invoiceId, description: i.description.trim().slice(0, 300), sac: i.sac.trim(), quantity: i.quantity, ratePaise: i.ratePaise, amountPaise: Math.round(i.quantity * i.ratePaise) } });
    await recompute(tx, invoiceId);
  });
  return { ok: true };
}

export async function removeLine(db: Db, ctx: Ctx, invoiceId: string, lineId: string): Promise<Result> {
  const d = await draftFor(db, ctx, invoiceId);
  if ("error" in d) return { ok: false, error: d.error as string };
  const line = await db.invoiceLine.findFirst({ where: { id: lineId, invoiceId } });
  if (!line) return { ok: false, error: "Line not found" };
  await db.$transaction(async (tx) => {
    await releaseTime(tx, line.timeEntryIds);
    await tx.invoiceLine.delete({ where: { id: lineId } });
    await recompute(tx, invoiceId);
  });
  return { ok: true };
}

/** Billable time finished and not yet on an invoice, for one client's tasks. */
export async function unbilledTime(db: Db, ctx: Ctx, clientId: string, before?: Date) {
  const rows = await db.timeEntry.findMany({
    where: { invoiceId: null, billable: true, endedAt: { not: null }, ...(before ? { startedAt: { lt: before } } : {}), task: { clientId, consultancyId: ctx.consultancyId, client: clientScope(ctx) } },
    select: { id: true, taskId: true, minutes: true, task: { select: { title: true } } },
    orderBy: { startedAt: "asc" },
  });
  return timeBlocks(rows.map((r) => ({ id: r.id, taskId: r.taskId, taskTitle: r.task.title, minutes: r.minutes })));
}

/** Puts a client's unbilled tracked time on a draft invoice, a line per task at the hourly rate. */
export async function addTimeLines(db: Db, ctx: Ctx, invoiceId: string, ratePaise: number): Promise<Result<{ lines: number; minutes: number }>> {
  const d = await draftFor(db, ctx, invoiceId);
  if ("error" in d) return { ok: false, error: d.error as string };
  if (!Number.isInteger(ratePaise) || ratePaise <= 0) return { ok: false, error: "Enter the hourly rate in rupees" };
  const blocks = await unbilledTime(db, ctx, d.inv!.clientId);
  const lines = planLines({ feeModel: "HOURLY", description: "Time", ratePaise, sac: "998512" }, "", { time: blocks });
  if (lines.length === 0) return { ok: false, error: "There is no billable time waiting to be invoiced for this client" };
  try {
    await db.$transaction(async (tx) => {
      for (const l of lines) await tx.invoiceLine.create({ data: { invoiceId, description: l.description, sac: l.sac, quantity: l.quantity, ratePaise: l.ratePaise, amountPaise: l.amountPaise, timeEntryIds: l.timeEntryIds ?? [] } });
      await claimTime(tx, invoiceId, lines.flatMap((l) => l.timeEntryIds ?? []));
      await recompute(tx, invoiceId);
    });
  } catch (e) {
    if (e instanceof Error && e.message === "TIME_TAKEN") return { ok: false, error: "Some of that time was billed on another invoice a moment ago. Try again." };
    throw e;
  }
  return { ok: true, lines: lines.length, minutes: blocks.reduce((n, b) => n + b.minutes, 0) };
}

/** A draft that was made by mistake: kept (its number stays used) but marked cancelled, and its tracked time freed. */
export async function voidDraft(db: Db, ctx: Ctx, invoiceId: string, reason: string): Promise<Result> {
  if (ctx.role !== "ADMIN") return { ok: false, error: "Only an admin can cancel an invoice" };
  const d = await draftFor(db, ctx, invoiceId);
  if ("error" in d) return { ok: false, error: d.error as string };
  if (reason.trim().length < 5) return { ok: false, error: "Say why it is being cancelled (at least 5 characters)" };
  await db.$transaction(async (tx) => {
    await tx.timeEntry.updateMany({ where: { invoiceId }, data: { invoiceId: null } });
    await tx.invoice.update({ where: { id: invoiceId }, data: { status: "VOID", voidedAt: new Date(), voidReason: reason.trim().slice(0, 300) } });
  });
  return { ok: true };
}

// ---- fee plans ----------------------------------------------------------------------------------------------------

export interface PlanInput {
  feeModel: string;
  description: string;
  ratePaise: number;
  sac: string;
  dueDays: number;
  dayOfMonth: number;
  autoDraft: boolean;
  startsOn: Date;
  endsOn: Date | null;
  active: boolean;
  headcount: number | null;
}

export async function savePlan(db: Db, ctx: Ctx, clientId: string, i: PlanInput): Promise<Result> {
  if (ctx.role !== "ADMIN") return { ok: false, error: "Only an admin can set a client's fees" };
  const client = await getClientFor(ctx, clientId);
  if (!client) return { ok: false, error: "Client not found" };
  const bad = checkPlan(i);
  if (bad) return { ok: false, error: bad };
  if (i.endsOn && i.endsOn < i.startsOn) return { ok: false, error: "The plan cannot end before it starts" };
  const data = {
    feeModel: i.feeModel as FeeModelName,
    description: i.description.trim().slice(0, 200),
    ratePaise: i.ratePaise,
    sac: i.sac.trim(),
    dueDays: i.dueDays,
    dayOfMonth: i.dayOfMonth,
    autoDraft: i.autoDraft,
    startsOn: i.startsOn,
    endsOn: i.endsOn,
    active: i.active,
    headcount: i.headcount,
  };
  await db.feePlan.upsert({ where: { clientId }, create: { ...data, consultancyId: ctx.consultancyId, clientId }, update: data });
  return { ok: true };
}

export async function deletePlan(db: Db, ctx: Ctx, clientId: string): Promise<Result> {
  if (ctx.role !== "ADMIN") return { ok: false, error: "Only an admin can set a client's fees" };
  const r = await db.feePlan.deleteMany({ where: { clientId, consultancyId: ctx.consultancyId, client: clientScope(ctx) } });
  return r.count ? { ok: true } : { ok: false, error: "No plan to remove" };
}

/** IST midnight at the start of a "2026-12" month, as the instant time entries are compared against. */
export const monthStart = (period: string): Date => new Date(new Date(`${period}-01T00:00:00.000Z`).getTime() - 330 * 60_000);

/**
 * Drafts the invoice a plan owes for a month. Safe to repeat: the source key makes a second attempt a no-op. Hourly plans bill all billable
 * tracked time before the start of the month that is not on an invoice yet; with nothing to bill nothing is drafted.
 */
export async function generateFromPlan(
  db: Db,
  plan: PlanLike & { consultancyId: string; clientId: string },
  period: string,
  now: Date = new Date(),
  opts: { through?: Date } = {},
): Promise<Result<{ id?: string; number?: string; skipped?: string }>> {
  const key = planSourceKey(plan.id, period);
  const existing = await db.invoice.findUnique({ where: { sourceKey: key }, select: { id: true, number: true } });
  if (existing) return { ok: true, id: existing.id, number: existing.number, skipped: "already drafted" };

  const heads = plan.feeModel === "PER_HEAD" ? (plan.headcount ?? (await db.employee.count({ where: { clientId: plan.clientId, status: { in: ["ACTIVE", "ON_NOTICE"] } } }))) : 0;
  const time =
    plan.feeModel === "HOURLY"
      ? await db.timeEntry.findMany({
          where: { invoiceId: null, billable: true, endedAt: { not: null }, startedAt: { lt: opts.through ?? monthStart(period) }, task: { clientId: plan.clientId } },
          select: { id: true, taskId: true, minutes: true, task: { select: { title: true } } },
          orderBy: { startedAt: "asc" },
        })
      : [];
  const lines = planLines(plan, period, { heads, time: timeBlocks(time.map((t) => ({ id: t.id, taskId: t.taskId, taskTitle: t.task.title, minutes: t.minutes }))) });
  if (lines.length === 0) return { ok: true, skipped: plan.feeModel === "HOURLY" ? "no billable time waiting" : "nothing to bill" };
  const res = await createDraft(db, { consultancyId: plan.consultancyId, clientId: plan.clientId, feeModel: plan.feeModel, lines, dueDays: plan.dueDays, sourceKey: key }, now);
  if (!res.ok) return res;
  return { ok: true, id: res.id, number: res.number };
}

// ---- sending ------------------------------------------------------------------------------------------------------

/** The secret address a client opens to see, pay and download an invoice. Made when it is first needed. */
export async function ensureShareToken(db: Db, invoiceId: string): Promise<string> {
  const inv = await db.invoice.findUniqueOrThrow({ where: { id: invoiceId }, select: { shareToken: true } });
  if (inv.shareToken) return inv.shareToken;
  const t = token();
  await db.invoice.update({ where: { id: invoiceId }, data: { shareToken: t } });
  return t;
}

export interface SendResult {
  email: number;
  whatsapp: number;
  warnings: string[];
  url: string | null;
}

/** Issues a draft (it becomes "sent") and tells the client's contacts by email and WhatsApp. An online link is added when Razorpay is set up. */
export async function sendInvoice(db: Db, ctx: Ctx, invoiceId: string, channels: { email: boolean; whatsapp: boolean }, now: Date = new Date()): Promise<Result<SendResult>> {
  const inv = await loadInvoice(db, ctx, invoiceId);
  if (!inv) return { ok: false, error: "Invoice not found" };
  if (inv.status === "VOID") return { ok: false, error: "A cancelled invoice cannot be sent" };
  if (inv.lines.length === 0) return { ok: false, error: "Add at least one line before sending" };
  const s = settlementOf(inv);
  if (inv.status === "PAID" || balanceOf(s) === 0) return { ok: false, error: "Nothing is owed on this invoice" };

  const warnings: string[] = [];
  const shareToken = await ensureShareToken(db, invoiceId);
  await db.invoice.update({ where: { id: invoiceId }, data: inv.status === "DRAFT" ? { status: "SENT", sentAt: now } : { sentAt: now } });

  if (razorpayConfig() && !inv.razorpayLinkId) {
    const link = await createRazorpayLink(db, ctx, invoiceId);
    if (!link.ok) warnings.push(link.error);
  }

  const base = await emailBaseUrl();
  const url = base ? `${base}/inv/${shareToken}` : null;
  const contacts = await db.clientContact.findMany({ where: { clientId: inv.clientId }, orderBy: { isPrimary: "desc" } });
  const out: SendResult = { email: 0, whatsapp: 0, warnings, url };
  const hour = now.toISOString().slice(0, 13);
  const amount = formatRupees(balanceOf(s));

  if (channels.email) {
    for (const c of contacts.filter((x) => x.email)) {
      const r = await queueSafely(
        {
          consultancyId: ctx.consultancyId, plan: ctx.plan, clientId: inv.clientId, channel: "EMAIL", to: c.email!, template: "hr_reminder",
          payload: { title: `Invoice ${inv.number} from ${inv.consultancy.name}`, body: `${amount} due by ${formatDate(inv.dueDate)}. Open the link to see the invoice, download it and pay.`, href: `/inv/${shareToken}` },
          dedupeKey: `invoice-send:${inv.id}:${c.id}:${hour}`,
        },
        now,
      );
      if (r === "queued") out.email++;
    }
    if (out.email === 0) warnings.push(contacts.some((x) => x.email) ? "The email was already queued in the last hour" : "No contact has an email address, so no email was queued");
  }
  if (channels.whatsapp) {
    for (const c of contacts.filter((x) => x.phone)) {
      const r = await queueSafely(
        {
          consultancyId: ctx.consultancyId, plan: ctx.plan, clientId: inv.clientId, channel: "WHATSAPP", to: c.phone!, template: "invoice_reminder",
          payload: { consultancy: inv.consultancy.name, invoice: inv.number, amount, dueDate: formatDate(inv.dueDate) },
          dedupeKey: `invoice-send-wa:${inv.id}:${c.id}:${hour}`,
        },
        now,
      );
      if (r === "queued") out.whatsapp++;
    }
    if (out.whatsapp === 0) warnings.push(contacts.some((x) => x.phone) ? "The WhatsApp message was already queued in the last hour, or WhatsApp is switched off" : "No contact has a phone number, so no WhatsApp message was queued");
  }
  return { ok: true, ...out };
}

// ---- payments and receipts ---------------------------------------------------------------------------------------

export interface PaymentInput {
  amountPaise: number;
  method: string;
  reference?: string | null;
  externalId?: string | null;
  paidAt?: Date;
}
const METHODS = ["UPI", "RAZORPAY", "BANK", "CASH"];

type Recorded = { paymentId: string; receiptNumber: string; invoiceId: string; status: string; consultancyId: string; clientId: string; invoiceNumber: string; balanceAfter: number };

/**
 * Records a payment against an invoice and issues its receipt, as one step. Used by the staff form and by the Razorpay webhook (which has
 * no signed-in person). A payment id that was already recorded is not recorded again.
 */
export async function recordPayment(
  db: Db,
  where: Prisma.InvoiceWhereInput,
  i: PaymentInput,
  now: Date = new Date(),
): Promise<Result<{ paymentId: string; receiptNumber: string; invoiceId: string; status: string; duplicate?: boolean }>> {
  if (!Number.isInteger(i.amountPaise) || i.amountPaise <= 0) return { ok: false, error: "Enter an amount more than 0" };
  const method = METHODS.includes(i.method) ? i.method : "BANK";
  try {
    const done: Recorded | { error: string } = await db.$transaction(async (tx) => {
      const inv = await tx.invoice.findFirst({ where, include: { payments: true, creditNotes: true } });
      if (!inv) return { error: "Invoice not found" };
      if (inv.status === "DRAFT") return { error: "Mark the invoice as sent before recording payments" };
      if (inv.status === "VOID") return { error: "A cancelled invoice cannot be paid" };
      const s = settlementOf(inv);
      if (i.amountPaise > balanceOf(s)) return { error: `Enter an amount no more than the balance due (${formatRupees(balanceOf(s))})` };
      const payment = await tx.payment.create({ data: { invoiceId: inv.id, amountPaise: i.amountPaise, method, reference: i.reference?.trim().slice(0, 100) || null, externalId: i.externalId ?? null, paidAt: i.paidAt ?? now } });
      const cons = await tx.consultancy.update({ where: { id: inv.consultancyId }, data: { nextReceiptNo: { increment: 1 } } });
      const number = documentNumber("RCT", cons.nextReceiptNo - 1, payment.paidAt);
      await tx.receipt.create({ data: { consultancyId: inv.consultancyId, invoiceId: inv.id, paymentId: payment.id, number, amountPaise: i.amountPaise, issuedAt: now } });
      const after = { ...s, paidPaise: s.paidPaise + i.amountPaise };
      const status = statusAfter(inv.status, after);
      await tx.invoice.update({ where: { id: inv.id }, data: { status } });
      return { paymentId: payment.id, receiptNumber: number, invoiceId: inv.id, status, consultancyId: inv.consultancyId, clientId: inv.clientId, invoiceNumber: inv.number, balanceAfter: balanceOf(after) };
    });
    if ("error" in done) return { ok: false, error: done.error };
    await queueReceiptEmail(db, done, i.amountPaise, now);
    return { ok: true, paymentId: done.paymentId, receiptNumber: done.receiptNumber, invoiceId: done.invoiceId, status: done.status };
  } catch (e) {
    if (P2002(e) && i.externalId) {
      const p = await db.payment.findUnique({ where: { externalId: i.externalId }, include: { receipt: true, invoice: { select: { id: true, status: true } } } });
      if (p) return { ok: true, paymentId: p.id, receiptNumber: p.receipt?.number ?? "", invoiceId: p.invoice.id, status: p.invoice.status, duplicate: true };
    }
    throw e;
  }
}

/** The receipt goes to the client's contacts by email, with the link to their invoice page. */
async function queueReceiptEmail(db: Db, r: Recorded, amountPaise: number, now: Date): Promise<void> {
  const [c, contacts] = await Promise.all([
    db.consultancy.findUnique({ where: { id: r.consultancyId }, select: { plan: true, name: true } }),
    db.clientContact.findMany({ where: { clientId: r.clientId, email: { not: null } } }),
  ]);
  if (!c || contacts.length === 0) return;
  const shareToken = await ensureShareToken(db, r.invoiceId);
  for (const ct of contacts) {
    await queueSafely(
      {
        consultancyId: r.consultancyId, plan: c.plan, clientId: r.clientId, channel: "EMAIL", to: ct.email!, template: "hr_reminder",
        payload: {
          title: `Receipt ${r.receiptNumber} from ${c.name}`,
          body: `Thank you: ${formatRupees(amountPaise)} received against invoice ${r.invoiceNumber}. ${r.balanceAfter > 0 ? `Balance still due: ${formatRupees(r.balanceAfter)}.` : "The invoice is paid in full."}`,
          href: `/inv/${shareToken}`,
        },
        dedupeKey: `receipt:${r.paymentId}:${ct.id}`,
      },
      now,
    );
  }
}

export async function recordTds(db: Db, ctx: Ctx, invoiceId: string, i: { amountPaise: number | null; section: string }): Promise<Result> {
  const inv = await loadInvoice(db, ctx, invoiceId);
  if (!inv) return { ok: false, error: "Invoice not found" };
  if (inv.status === "DRAFT" || inv.status === "VOID") return { ok: false, error: "TDS is recorded on an invoice that has been sent" };
  const s = settlementOf(inv);
  const bad = checkTds({ amountPaise: i.amountPaise, balancePaise: balanceOf(s), alreadyPaise: inv.tdsPaise });
  if (bad) return { ok: false, error: bad };
  const tdsPaise = i.amountPaise!;
  await db.invoice.update({ where: { id: invoiceId }, data: { tdsPaise, tdsSection: tdsPaise > 0 ? i.section.trim().slice(0, 20) || null : null, status: statusAfter(inv.status, { ...s, tdsPaise }) } });
  return { ok: true };
}

// ---- credit notes -----------------------------------------------------------------------------------------------

/** Reduces what is owed on an issued invoice. A credit for all of it (nothing paid yet) cancels the invoice and frees its tracked time. */
export async function issueCreditNote(
  db: Db,
  ctx: Ctx,
  invoiceId: string,
  i: { subtotalPaise: number | null; reason: string; full: boolean },
  now: Date = new Date(),
): Promise<Result<{ number: string; cancelled: boolean }>> {
  if (ctx.role !== "ADMIN") return { ok: false, error: "Only an admin can issue a credit note" };
  const inv = await loadInvoice(db, ctx, invoiceId);
  if (!inv) return { ok: false, error: "Invoice not found" };
  if (inv.status === "DRAFT") return { ok: false, error: "A draft has not been issued. Cancel it instead." };
  if (inv.status === "VOID") return { ok: false, error: "This invoice is already cancelled" };
  const s = settlementOf(inv);
  const supplierState = inv.consultancy.state ?? inv.placeOfSupply;
  let amounts: { subtotalPaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number; totalPaise: number };
  if (i.full) {
    if (s.paidPaise > 0 || s.tdsPaise > 0 || s.creditedPaise > 0) return { ok: false, error: "A full credit is only possible when nothing has been paid, deducted or credited yet. Credit an amount instead." };
    if (i.reason.trim().length < 5) return { ok: false, error: "Say why the credit note is being issued (at least 5 characters)" };
    amounts = { subtotalPaise: inv.subtotalPaise, cgstPaise: inv.cgstPaise, sgstPaise: inv.sgstPaise, igstPaise: inv.igstPaise, totalPaise: inv.totalPaise };
  } else {
    const c = checkCredit({ subtotalPaise: i.subtotalPaise, reason: i.reason, supplierState, placeOfSupply: inv.placeOfSupply, balancePaise: balanceOf(s) });
    if ("error" in c) return { ok: false, error: c.error };
    amounts = c.gst;
  }
  const out = await db.$transaction(async (tx) => {
    const cons = await tx.consultancy.update({ where: { id: ctx.consultancyId }, data: { nextCreditNoteNo: { increment: 1 } } });
    const number = documentNumber("CN", cons.nextCreditNoteNo - 1, now);
    await tx.creditNote.create({ data: { consultancyId: ctx.consultancyId, invoiceId, clientId: inv.clientId, number, reason: i.reason.trim().slice(0, 300), ...amounts, issueDate: now, createdById: ctx.userId } });
    const status = statusAfter(inv.status, { ...s, creditedPaise: s.creditedPaise + amounts.totalPaise });
    const cancelled = status === "VOID";
    await tx.invoice.update({ where: { id: invoiceId }, data: { status, ...(cancelled ? { voidedAt: now, voidReason: `Cancelled by credit note ${number}: ${i.reason.trim().slice(0, 200)}` } : {}) } });
    if (cancelled) await tx.timeEntry.updateMany({ where: { invoiceId }, data: { invoiceId: null } });
    return { number, cancelled };
  });
  return { ok: true, ...out };
}

// ---- Razorpay ----------------------------------------------------------------------------------------------------

/** Creates (or replaces) the online payment link for what is still owed. Fails with a plain message when Razorpay is not set up. */
export async function createRazorpayLink(db: Db, ctx: Ctx, invoiceId: string, opts: { fetchImpl?: typeof fetch; env?: Record<string, string | undefined> } = {}): Promise<Result<{ url: string }>> {
  const cfg = razorpayConfig(opts.env ?? process.env);
  if (!cfg) return { ok: false, error: RAZORPAY_MISSING };
  const inv = await loadInvoice(db, ctx, invoiceId);
  if (!inv) return { ok: false, error: "Invoice not found" };
  if (inv.status === "DRAFT" || inv.status === "VOID" || inv.status === "PAID") return { ok: false, error: "A payment link is made for an invoice that has been sent and is not yet paid" };
  const owed = balanceOf(settlementOf(inv));
  if (owed <= 0) return { ok: false, error: "Nothing is owed on this invoice" };
  const contact = await db.clientContact.findFirst({ where: { clientId: inv.clientId }, orderBy: { isPrimary: "desc" } });
  const f = opts.fetchImpl ?? fetch;
  const auth = `Basic ${Buffer.from(`${cfg.keyId}:${cfg.keySecret}`).toString("base64")}`;
  const res = await f("https://api.razorpay.com/v1/payment_links", {
    method: "POST",
    headers: { Authorization: auth, "Content-Type": "application/json" },
    body: JSON.stringify(paymentLinkRequest({ invoiceId: inv.id, number: inv.number, amountPaise: owed, clientName: inv.client.name, email: contact?.email, phone: contact?.phone })),
  }).catch(() => null);
  if (!res) return { ok: false, error: "Could not reach Razorpay. Try again in a minute." };
  const body = (await res.json().catch(() => null)) as { id?: string; short_url?: string; error?: { description?: string } } | null;
  if (!res.ok || !body?.id || !body.short_url) return { ok: false, error: `Razorpay refused the link: ${body?.error?.description ?? `error ${res.status}`}` };
  // The old link's amount is stale: cancel it, best effort.
  if (inv.razorpayLinkId) await f(`https://api.razorpay.com/v1/payment_links/${encodeURIComponent(inv.razorpayLinkId)}/cancel`, { method: "POST", headers: { Authorization: auth } }).catch(() => null);
  await db.invoice.update({ where: { id: invoiceId }, data: { razorpayLinkId: body.id, paymentLinkUrl: body.short_url } });
  return { ok: true, url: body.short_url };
}

/** A payment_link.paid event: records the payment and its receipt. The invoice is found by the link id. */
export async function applyPaidEvent(db: Db, ev: PaidEvent, now: Date = new Date()): Promise<Result<{ duplicate?: boolean; recordedPaise?: number }>> {
  const inv = await db.invoice.findFirst({ where: { razorpayLinkId: ev.linkId }, include: { payments: true, creditNotes: true } });
  if (!inv) return { ok: false, error: "No invoice has that payment link" };
  const owed = balanceOf(settlementOf(inv));
  const pay = Math.min(ev.amountPaise, owed);
  if (pay <= 0) return { ok: true, duplicate: true };
  const extra = ev.amountPaise > pay ? ` (paid ${formatRupees(ev.amountPaise - pay)} more than was owed: refund or credit it)` : "";
  const r = await recordPayment(db, { id: inv.id }, { amountPaise: pay, method: "RAZORPAY", reference: `${ev.paymentId}${extra}`, externalId: ev.paymentId }, now);
  if (!r.ok) return r;
  return { ok: true, duplicate: r.duplicate, recordedPaise: pay };
}

// ---- reading -----------------------------------------------------------------------------------------------------

/** Invoices with money still owed, for the ageing report. */
export async function outstanding(db: Db, ctx: Ctx) {
  const rows = await db.invoice.findMany({
    where: invoiceWhere(ctx, { status: { in: ["SENT", "PARTIALLY_PAID"] } }),
    include: { client: { select: { id: true, name: true } }, payments: { select: { amountPaise: true } }, creditNotes: { select: { totalPaise: true } } },
  });
  return rows.map((r) => ({ id: r.id, number: r.number, clientId: r.client.id, clientName: r.client.name, dueDate: r.dueDate, balancePaise: balanceOf(settlementOf(r)) }));
}
