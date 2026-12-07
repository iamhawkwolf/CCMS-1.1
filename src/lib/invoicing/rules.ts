// Invoicing rules (T22), pure: what is owed, fee plans and when they draft an invoice, the lines a plan makes, the ageing buckets,
// the UPI link, the Razorpay request and webhook check, and TDS. Database work is in service.ts. All money is whole paise.
import { createHmac, timingSafeEqual } from "node:crypto";
import { computeGst, formatRupees, lineAmountPaise, type GstSplit } from "@/lib/billing/gst";
import { istDateKey } from "@/lib/time";

export const FEE_MODELS = ["RETAINER", "FIXED", "HOURLY", "PER_HEAD"] as const;
export type FeeModelName = (typeof FEE_MODELS)[number];
export const FEE_LABEL: Record<FeeModelName, string> = { RETAINER: "Monthly retainer", FIXED: "Fixed fee", HOURLY: "Hourly", PER_HEAD: "Per head, per month" };
export const FEE_RATE_LABEL: Record<FeeModelName, string> = { RETAINER: "Fee per month (₹, before GST)", FIXED: "Total fee (₹, before GST)", HOURLY: "Rate per hour (₹, before GST)", PER_HEAD: "Rate per head per month (₹, before GST)" };
export const isFeeModel = (v: string): v is FeeModelName => (FEE_MODELS as readonly string[]).includes(v);

export const DEFAULT_SAC = "998512";
export const MAX_DUE_DAYS = 120;
export const MAX_RATE_PAISE = 100_000_000_00; // one crore rupees

// ---- what is owed ---------------------------------------------------------------------------------------------------

export interface Settlement { totalPaise: number; paidPaise: number; creditedPaise: number; tdsPaise: number }

/** What the client still has to pay: the total less credit notes, TDS they deducted, and payments. Never below zero. */
export const balanceOf = (s: Settlement): number => Math.max(0, s.totalPaise - s.creditedPaise - s.tdsPaise - s.paidPaise);

export type InvoiceStatusName = "DRAFT" | "SENT" | "PARTIALLY_PAID" | "PAID" | "VOID";

/** The status after a payment, credit or TDS entry. A draft stays a draft, a void one stays void; fully credited and unpaid is void. */
export function statusAfter(current: InvoiceStatusName, s: Settlement): InvoiceStatusName {
  if (current === "DRAFT" || current === "VOID") return current;
  if (s.creditedPaise >= s.totalPaise && s.paidPaise === 0) return "VOID";
  if (balanceOf(s) === 0) return "PAID";
  return s.paidPaise + s.tdsPaise + s.creditedPaise > 0 ? "PARTIALLY_PAID" : "SENT";
}

// ---- periods ----------------------------------------------------------------------------------------------------------

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2026-12" for the month of an Indian calendar day. */
export const periodOf = (now: Date): string => istDateKey(now).slice(0, 7);
export const monthLabel = (period: string): string => { const m = /^(\d{4})-(\d{2})$/.exec(period); return m ? `${MONTHS[Number(m[2]) - 1]} ${m[1]}` : period; };
export function previousPeriod(period: string): string {
  const [y, m] = period.split("-").map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}
const daysInMonth = (period: string): number => { const [y, m] = period.split("-").map(Number) as [number, number]; return new Date(Date.UTC(y, m, 0)).getUTCDate(); };

export interface PlanLike {
  id: string; feeModel: FeeModelName; description: string; ratePaise: number; sac: string; dueDays: number; dayOfMonth: number; autoDraft: boolean;
  startsOn: Date; endsOn: Date | null; active: boolean; headcount: number | null; lastPeriod: string | null;
}

/**
 * The month a plan should draft an invoice for today, or null. Retainers, hourly and per head plans draft once a month from the chosen
 * day (a day the month does not have, like the 31st, means its last day); a fixed fee is never drafted by itself. Only the current month
 * is drafted: a month missed while the plan was off is not back-filled.
 */
export function planDue(plan: PlanLike, now: Date): string | null {
  if (!plan.active || !plan.autoDraft || plan.feeModel === "FIXED") return null;
  const today = istDateKey(now), period = today.slice(0, 7);
  if (plan.lastPeriod === period) return null;
  if (today < istDateKey(plan.startsOn) || (plan.endsOn && today > istDateKey(plan.endsOn))) return null;
  const day = Number(today.slice(8, 10));
  return day >= Math.min(plan.dayOfMonth, daysInMonth(period)) ? period : null;
}

/** The key that stops one plan drafting two invoices for one month. */
export const planSourceKey = (planId: string, period: string): string => `plan:${planId}:${period}`;

// ---- lines ----------------------------------------------------------------------------------------------------------------

export interface DraftLine { description: string; sac: string; quantity: number; ratePaise: number; amountPaise: number; timeEntryIds?: string[] }

export interface TimeBlock { taskId: string; title: string; minutes: number; entryIds: string[] }

/** Hours to two decimals, so what the invoice shows multiplies to what it charges. */
export const hoursOf = (minutes: number): number => Math.round((minutes / 60) * 100) / 100;

const line = (description: string, sac: string, quantity: number, ratePaise: number, extra: Partial<DraftLine> = {}): DraftLine => ({ description, sac, quantity, ratePaise, amountPaise: lineAmountPaise({ quantity, ratePaise }), ...extra });

/** What a plan bills for a month. Hourly plans bill tracked time (a line per task); the others are one line. Empty means nothing to bill. */
export function planLines(plan: Pick<PlanLike, "feeModel" | "description" | "ratePaise" | "sac">, period: string, input: { heads?: number; time?: readonly TimeBlock[] } = {}): DraftLine[] {
  switch (plan.feeModel) {
    case "RETAINER": return [line(`${plan.description}, ${monthLabel(period)}`, plan.sac, 1, plan.ratePaise)];
    case "FIXED": return [line(plan.description, plan.sac, 1, plan.ratePaise)];
    case "PER_HEAD": return (input.heads ?? 0) > 0 ? [line(`${plan.description}, ${monthLabel(period)} (${input.heads} heads)`, plan.sac, input.heads!, plan.ratePaise)] : [];
    case "HOURLY": return (input.time ?? []).filter((t) => t.minutes > 0).map((t) => line(`${plan.description}: ${t.title}`, plan.sac, hoursOf(t.minutes), plan.ratePaise, { timeEntryIds: t.entryIds }));
  }
}

/** Groups tracked entries into one block per task. */
export function timeBlocks(entries: ReadonlyArray<{ id: string; taskId: string; taskTitle: string; minutes: number }>): TimeBlock[] {
  const map = new Map<string, TimeBlock>();
  for (const e of entries) {
    const b = map.get(e.taskId) ?? { taskId: e.taskId, title: e.taskTitle, minutes: 0, entryIds: [] };
    b.minutes += e.minutes; b.entryIds.push(e.id);
    map.set(e.taskId, b);
  }
  return [...map.values()].sort((a, b) => a.title.localeCompare(b.title));
}

/** Totals and GST for a set of lines: CGST and SGST inside the supplier's state, IGST outside. */
export function invoiceTotals(lines: ReadonlyArray<{ amountPaise: number }>, supplierState: string, placeOfSupply: string): GstSplit {
  return computeGst(lines.reduce((a, l) => a + l.amountPaise, 0), supplierState, placeOfSupply);
}

export function checkLine(i: { description: string; quantity: number; ratePaise: number }): string | null {
  if (i.description.trim().length < 2) return "Describe what you are billing for";
  if (!(i.quantity > 0) || i.quantity > 100_000) return "Quantity must be more than 0";
  if (!Number.isInteger(i.ratePaise) || i.ratePaise <= 0 || i.ratePaise > MAX_RATE_PAISE) return "Rate must be more than 0";
  return null;
}

export function checkPlan(i: { feeModel: string; description: string; ratePaise: number; dueDays: number; dayOfMonth: number; sac: string; headcount: number | null }): string | null {
  if (!isFeeModel(i.feeModel)) return "Pick how this client is billed";
  if (i.description.trim().length < 2) return "Describe what the invoice line should say";
  if (!Number.isInteger(i.ratePaise) || i.ratePaise <= 0 || i.ratePaise > MAX_RATE_PAISE) return "Enter the rate in rupees, more than 0";
  if (!Number.isInteger(i.dueDays) || i.dueDays < 0 || i.dueDays > MAX_DUE_DAYS) return `Payment due days must be 0 to ${MAX_DUE_DAYS}`;
  if (!Number.isInteger(i.dayOfMonth) || i.dayOfMonth < 1 || i.dayOfMonth > 31) return "The day of the month to draft on must be 1 to 31";
  if (!/^\d{4,8}$/.test(i.sac.trim())) return "The SAC code is 4 to 8 digits";
  if (i.headcount !== null && (!Number.isInteger(i.headcount) || i.headcount < 1 || i.headcount > 100_000)) return "Head count must be a whole number, 1 or more";
  return null;
}

// ---- ageing ----------------------------------------------------------------------------------------------------------------

export const AGEING_BUCKETS = ["CURRENT", "D0_30", "D31_60", "D60_PLUS"] as const;
export type AgeingBucket = (typeof AGEING_BUCKETS)[number];
export const AGEING_LABEL: Record<AgeingBucket, string> = { CURRENT: "Not yet due", D0_30: "0 to 30 days", D31_60: "31 to 60 days", D60_PLUS: "Over 60 days" };

/** Days past the due date decide the bucket. A due date today or later is not yet due. */
export function ageingBucket(due: Date, now: Date): AgeingBucket {
  const days = Math.round((Date.parse(`${istDateKey(now)}T00:00:00Z`) - Date.UTC(due.getUTCFullYear(), due.getUTCMonth(), due.getUTCDate())) / 86_400_000);
  return days <= 0 ? "CURRENT" : days <= 30 ? "D0_30" : days <= 60 ? "D31_60" : "D60_PLUS";
}

export interface AgeingRow { clientId: string; client: string; buckets: Record<AgeingBucket, number>; total: number; invoices: number }
export interface AgeingReport { rows: AgeingRow[]; totals: Record<AgeingBucket, number>; total: number }

export function ageingReport(invoices: ReadonlyArray<{ clientId: string; clientName: string; dueDate: Date; balancePaise: number }>, now: Date): AgeingReport {
  const zero = (): Record<AgeingBucket, number> => ({ CURRENT: 0, D0_30: 0, D31_60: 0, D60_PLUS: 0 });
  const map = new Map<string, AgeingRow>();
  const totals = zero();
  for (const i of invoices) {
    if (i.balancePaise <= 0) continue;
    const b = ageingBucket(i.dueDate, now);
    const r = map.get(i.clientId) ?? { clientId: i.clientId, client: i.clientName, buckets: zero(), total: 0, invoices: 0 };
    r.buckets[b] += i.balancePaise; r.total += i.balancePaise; r.invoices++; totals[b] += i.balancePaise;
    map.set(i.clientId, r);
  }
  const rows = [...map.values()].sort((a, b) => b.buckets.D60_PLUS - a.buckets.D60_PLUS || b.total - a.total || a.client.localeCompare(b.client));
  return { rows, totals, total: rows.reduce((n, r) => n + r.total, 0) };
}

// ---- TDS ------------------------------------------------------------------------------------------------------------------------

export const TDS_SECTIONS = ["194J", "194C", "194H", "194JB", "Other"] as const;

/** TDS is worked on the amount before GST. */
export const tdsSuggestion = (subtotalPaise: number, percent: number): number => Math.round((subtotalPaise * percent) / 100);

export function checkTds(i: { amountPaise: number | null; balancePaise: number; alreadyPaise: number }): string | null {
  if (i.amountPaise === null || !Number.isInteger(i.amountPaise) || i.amountPaise < 0) return "Enter the TDS amount in rupees";
  if (i.amountPaise > i.balancePaise + i.alreadyPaise) return `TDS cannot be more than what is still owed (${formatRupees(i.balancePaise + i.alreadyPaise)})`;
  return null;
}

// ---- UPI and Razorpay ------------------------------------------------------------------------------------------------

export const isUpiId = (v: string): boolean => /^[A-Za-z0-9._-]{2,64}@[A-Za-z]{2,32}$/.test(v.trim());

/** A upi://pay link: opens the payer's UPI app with the payee, amount and a note filled in. Null when there is no valid UPI id or nothing owed. */
export function upiUri(i: { vpa: string | null; payee: string; amountPaise: number; note: string }): string | null {
  if (!i.vpa || !isUpiId(i.vpa) || i.amountPaise <= 0) return null;
  const q = new URLSearchParams({ pa: i.vpa.trim(), pn: i.payee.slice(0, 60), am: (i.amountPaise / 100).toFixed(2), cu: "INR", tn: i.note.slice(0, 60) });
  return `upi://pay?${q.toString().replace(/\+/g, "%20")}`;
}

export interface RazorpayConfig { keyId: string; keySecret: string }
export function razorpayConfig(env: Record<string, string | undefined> = process.env): RazorpayConfig | null {
  const keyId = env.RAZORPAY_KEY_ID?.trim(), keySecret = env.RAZORPAY_KEY_SECRET?.trim();
  return keyId && keySecret ? { keyId, keySecret } : null;
}
export const RAZORPAY_MISSING = "Online payment links are not set up. Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to the server settings (see .env.example), or use the UPI details.";

export interface PaymentLinkRequest { amount: number; currency: "INR"; accept_partial: false; reference_id: string; description: string; customer?: { name?: string; email?: string; contact?: string }; notify: { sms: false; email: false }; reminder_enable: false; notes: Record<string, string> }

/** The body sent to Razorpay to create a payment link for the amount still owed. We send the messages ourselves, so Razorpay sends none. */
export function paymentLinkRequest(i: { invoiceId: string; number: string; amountPaise: number; clientName: string; email?: string | null; phone?: string | null }): PaymentLinkRequest {
  const contact = i.phone?.replace(/[^\d+]/g, "");
  return {
    amount: i.amountPaise, currency: "INR", accept_partial: false, reference_id: i.invoiceId.slice(0, 40), description: `Invoice ${i.number}`.slice(0, 2048),
    customer: { name: i.clientName.slice(0, 50), ...(i.email ? { email: i.email } : {}), ...(contact && /^\+?\d{10,15}$/.test(contact) ? { contact } : {}) },
    notify: { sms: false, email: false }, reminder_enable: false, notes: { invoiceId: i.invoiceId, invoice: i.number },
  };
}

/** Razorpay signs the raw request body with the webhook secret (HMAC SHA256, hex). */
export function verifyWebhookSignature(rawBody: string, signature: string | null | undefined, secret: string): boolean {
  if (!signature || !secret) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const a = Buffer.from(expected), b = Buffer.from(signature.trim());
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface PaidEvent { linkId: string; paymentId: string; amountPaise: number; invoiceId: string | null }

/** The facts from a payment_link.paid event, or null when it is another event or malformed. */
export function parsePaidEvent(body: unknown): PaidEvent | null {
  const b = body as { event?: string; payload?: { payment_link?: { entity?: { id?: string; notes?: Record<string, string> } }; payment?: { entity?: { id?: string; amount?: number } } } } | null;
  if (b?.event !== "payment_link.paid") return null;
  const link = b.payload?.payment_link?.entity, pay = b.payload?.payment?.entity;
  if (!link?.id || !pay?.id || !Number.isInteger(pay.amount) || (pay.amount as number) <= 0) return null;
  return { linkId: link.id, paymentId: pay.id, amountPaise: pay.amount as number, invoiceId: link.notes?.invoiceId ?? null };
}

// ---- credit notes -------------------------------------------------------------------------------------------------------

/** A credit note for an amount before GST, taxed the way the invoice was. Null reason text means fine. */
export function checkCredit(i: { subtotalPaise: number | null; reason: string; supplierState: string; placeOfSupply: string; balancePaise: number }): { error: string } | { gst: GstSplit } {
  if (i.subtotalPaise === null || !Number.isInteger(i.subtotalPaise) || i.subtotalPaise <= 0) return { error: "Enter the amount to credit in rupees, before GST" };
  if (i.reason.trim().length < 5) return { error: "Say why the credit note is being issued (at least 5 characters)" };
  const gst = computeGst(i.subtotalPaise, i.supplierState, i.placeOfSupply);
  return gst.totalPaise > i.balancePaise ? { error: `A credit note cannot be more than what is still owed (${formatRupees(i.balancePaise)}, including GST)` } : { gst };
}

/** The number a document gets: PREFIX/2026-27/0001 (the financial year runs April to March). */
export { invoiceNumber as documentNumber } from "@/lib/billing/gst";
