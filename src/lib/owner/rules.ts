// T45: owner console rules that need no database: what each plan costs, who is overdue, and how a Razorpay billing event reads.
import type { Plan } from "@prisma/client";

/** Per month, in paise, before GST (docs/pricing.md). Razorpay plans are made from these. */
export const PLAN_PRICE_PAISE: Record<Plan, number> = { STARTER: 99_900, GROWTH: 249_900, PRO: 499_900 };
export const PLAN_LABEL: Record<Plan, string> = { STARTER: "Starter", GROWTH: "Growth", PRO: "Pro" };
export const PLANS: Plan[] = ["STARTER", "GROWTH", "PRO"];
export const isPlan = (v: unknown): v is Plan => typeof v === "string" && (PLANS as string[]).includes(v);

/** What Razorpay charges each month for a plan. GST is not added here: see docs/pricing.md and the T45 notes. */
export const planAmountPaise = (plan: Plan): number => PLAN_PRICE_PAISE[plan];

/** Days after paid-until before a customer counts as overdue (the banner is shown from the first day past it). One place to change. */
export const BILLING_GRACE_DAYS = 7;

const DAY = 86_400_000;

export type PaymentState = "NOT_TRACKED" | "PAID" | "DUE" | "OVERDUE";
export interface PaymentStatus { state: PaymentState; /** Days past paid-until (0 when not past it). */ daysLate: number; label: string }

/**
 * Where a customer stands. Not tracked: nothing paid or promised yet (a trial, or billing not set up).
 * Paid: paid-until is today or later. Due: past it but inside the grace period. Overdue: past the grace period, or an auto-debit was halted or cancelled.
 */
export function paymentStatus(c: { paidUntil: Date | null; overdueSince: Date | null }, now: Date = new Date()): PaymentStatus {
  const late = c.paidUntil ? Math.max(0, Math.floor((now.getTime() - c.paidUntil.getTime()) / DAY)) : 0;
  if (c.overdueSince) return { state: "OVERDUE", daysLate: late, label: "Overdue" };
  if (!c.paidUntil) return { state: "NOT_TRACKED", daysLate: 0, label: "No payment yet" };
  if (c.paidUntil.getTime() >= now.getTime()) return { state: "PAID", daysLate: 0, label: "Paid" };
  return late > BILLING_GRACE_DAYS ? { state: "OVERDUE", daysLate: late, label: "Overdue" } : { state: "DUE", daysLate: late, label: "Payment due" };
}

/** The same month and day one month later, held to the last day of a shorter month (31 Jan + 1 month = 28 or 29 Feb). */
export function addMonth(d: Date): Date {
  const out = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1, d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()));
  const last = new Date(Date.UTC(out.getUTCFullYear(), out.getUTCMonth() + 1, 0)).getUTCDate();
  out.setUTCDate(Math.min(d.getUTCDate(), last));
  return out;
}

/** New paid-until after a payment: never earlier than the current one. */
export const extendPaidUntil = (current: Date | null, periodTo: Date): Date => (current && current.getTime() > periodTo.getTime() ? current : periodTo);

/** The end of the month a charge pays for: Razorpay's own period end when it is sensible, otherwise a month on from the later of today and paid-until. */
export function chargedUntil(razorpayEnd: Date | null, current: Date | null, now: Date): Date {
  if (razorpayEnd && razorpayEnd.getTime() > now.getTime()) return razorpayEnd;
  const from = current && current.getTime() > now.getTime() ? current : now;
  return addMonth(from);
}

// ---- manual ledger entries ---------------------------------------------------------------------------------------------

export const METHODS = ["UPI", "BANK", "RAZORPAY"] as const;
export type Method = (typeof METHODS)[number];

export interface ManualPayment { amountPaise: number; paidOn: Date; method: Method; reference: string | null; periodFrom: Date; periodTo: Date; note: string | null }
export type Checked<T> = { ok: true; value: T } | { ok: false; error: string };

const dateOf = (raw: string): Date | null => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const d = new Date(`${raw}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== raw ? null : d;
};

/** "2,499" or "2499.50" rupees as paise, or null. */
export function rupeesToPaiseText(raw: string): number | null {
  const t = raw.replace(/[₹,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

export function parseManualPayment(f: Record<string, string>, now: Date = new Date()): Checked<ManualPayment> {
  const amountPaise = rupeesToPaiseText(f.amount ?? "");
  if (amountPaise === null || amountPaise <= 0) return { ok: false, error: "Enter the amount in rupees" };
  if (amountPaise > 10_000_000_00) return { ok: false, error: "That amount looks too large" };
  const paidOn = dateOf(f.paidOn ?? "");
  if (!paidOn) return { ok: false, error: "Pick the date it was paid" };
  if (paidOn.getTime() > now.getTime() + DAY) return { ok: false, error: "The payment date cannot be in the future" };
  if (!(METHODS as readonly string[]).includes(f.method ?? "")) return { ok: false, error: "Pick UPI, bank transfer or Razorpay" };
  const periodFrom = dateOf(f.periodFrom ?? ""), periodTo = dateOf(f.periodTo ?? "");
  if (!periodFrom || !periodTo) return { ok: false, error: "Pick the period this payment covers (from and to)" };
  if (periodTo.getTime() < periodFrom.getTime()) return { ok: false, error: "The period must end after it starts" };
  if (periodTo.getTime() - periodFrom.getTime() > 400 * DAY) return { ok: false, error: "A payment can cover at most about a year" };
  const reference = (f.reference ?? "").trim().slice(0, 120) || null;
  const note = (f.note ?? "").trim().slice(0, 300) || null;
  return { ok: true, value: { amountPaise, paidOn, method: f.method as Method, reference, periodFrom, periodTo, note } };
}

// ---- Razorpay billing events -----------------------------------------------------------------------------------------

export const BILLING_EVENTS = ["subscription.authenticated", "subscription.activated", "subscription.charged", "subscription.pending", "subscription.halted", "subscription.cancelled", "payment.failed"] as const;
export type BillingEventType = (typeof BILLING_EVENTS)[number];

export interface BillingEventFacts {
  type: BillingEventType;
  subscriptionId: string | null;
  /** The consultancy we put in the subscription's notes when we made it. */
  consultancyId: string | null;
  currentEnd: Date | null;
  paymentId: string | null;
  amountPaise: number | null;
  failure: string | null;
}

type Entity = { id?: string; amount?: number; current_end?: number | null; notes?: Record<string, unknown> | unknown[]; subscription_id?: string; error_description?: string; error_code?: string };

/** The facts from a billing event, or null when it is another event or is malformed. */
export function parseBillingEvent(body: unknown): BillingEventFacts | null {
  const b = body as { event?: string; payload?: { subscription?: { entity?: Entity }; payment?: { entity?: Entity } } } | null;
  const type = (BILLING_EVENTS as readonly string[]).includes(b?.event ?? "") ? (b!.event as BillingEventType) : null;
  if (!type) return null;
  const sub = b?.payload?.subscription?.entity, pay = b?.payload?.payment?.entity;
  const note = (e: Entity | undefined): string | null => {
    const v = e?.notes && !Array.isArray(e.notes) ? e.notes.consultancyId : null;
    return typeof v === "string" && v ? v : null;
  };
  const subscriptionId = sub?.id ?? pay?.subscription_id ?? null;
  const consultancyId = note(sub) ?? note(pay);
  if (!subscriptionId && !consultancyId) return null;
  const amount = Number.isInteger(pay?.amount) && (pay!.amount as number) > 0 ? (pay!.amount as number) : null;
  if (type === "subscription.charged" && (!pay?.id || amount === null)) return null;
  const end = typeof sub?.current_end === "number" && sub.current_end > 0 ? new Date(sub.current_end * 1000) : null;
  return { type, subscriptionId, consultancyId, currentEnd: end, paymentId: pay?.id ?? null, amountPaise: amount, failure: pay?.error_description ?? pay?.error_code ?? null };
}

export function billingWebhookSecret(env: Record<string, string | undefined> = process.env): string | null {
  return env.RAZORPAY_BILLING_WEBHOOK_SECRET?.trim() || null;
}

export const RAZORPAY_BILLING_MISSING = "Razorpay is not set up. Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to the server settings (see .env.example). You can still record payments by hand.";
