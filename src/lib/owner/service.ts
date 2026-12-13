// T45: owner console operations that touch the database. Every function takes the database handle, so tests can pass a stand-in.
import type { BillingSubStatus, Plan, Prisma, PrismaClient } from "@prisma/client";
import { issueInvite, normalizeEmail } from "@/lib/team/service";
import { platformOwnerEmails } from "@/lib/compliance/platform";
import { cancelSubscription, changeSubscriptionPlan, createPlan, createSubscription, razorpayReady, type RzpOpts } from "./razorpay";
import { RAZORPAY_BILLING_MISSING, chargedUntil, extendPaidUntil, isPlan, planAmountPaise, type BillingEventFacts, type ManualPayment } from "./rules";

type Db = PrismaClient;
export type Result<T> = ({ ok: true } & T) | { ok: false; error: string };

// ---- customers ---------------------------------------------------------------------------------------------------------

export interface CustomerRow {
  id: string; name: string; plan: Plan; status: "ACTIVE" | "SUSPENDED"; isDemo: boolean; createdAt: Date; paidUntil: Date | null; overdueSince: Date | null;
  users: number; clients: number; lastLoginAt: Date | null; subscriptionStatus: BillingSubStatus | null; isOwnerAccount: boolean;
}

/** Every real consultancy with its counts. Demo consultancies are left out; `demoCount` says how many there are. */
export async function listCustomers(db: Db, ownerEmails: string[] = platformOwnerEmails()): Promise<{ rows: CustomerRow[]; demoCount: number }> {
  const [list, demoCount] = await Promise.all([
    db.consultancy.findMany({
      where: { isDemo: false },
      orderBy: { createdAt: "desc" },
      select: {
        id: true, name: true, plan: true, status: true, isDemo: true, createdAt: true, paidUntil: true, overdueSince: true,
        billingSubscription: { select: { status: true } },
        _count: { select: { users: true, clients: true } },
        users: { select: { email: true, role: true, lastLoginAt: true } },
      },
    }),
    db.consultancy.count({ where: { isDemo: true } }),
  ]);
  const rows = list.map((c) => ({
    id: c.id, name: c.name, plan: c.plan, status: c.status, isDemo: c.isDemo, createdAt: c.createdAt, paidUntil: c.paidUntil, overdueSince: c.overdueSince,
    users: c._count.users, clients: c._count.clients,
    lastLoginAt: c.users.reduce<Date | null>((m, u) => (u.lastLoginAt && (!m || u.lastLoginAt > m) ? u.lastLoginAt : m), null),
    subscriptionStatus: c.billingSubscription?.status ?? null,
    isOwnerAccount: c.users.some((u) => u.role === "ADMIN" && ownerEmails.includes(u.email.toLowerCase())),
  }));
  return { rows, demoCount };
}

export interface NewCustomer { name: string; adminName: string; adminEmail: string; plan: string; billingEmail: string }

/** A new consultancy and a one-time link for its first admin. No password is set or sent here: the admin chooses it on the link. */
export async function addCustomer(db: Db, ownerUserId: string, i: NewCustomer): Promise<Result<{ consultancyId: string; token: string }>> {
  const name = i.name.trim();
  if (name.length < 2) return { ok: false, error: "Enter the consultancy's name" };
  if (!isPlan(i.plan)) return { ok: false, error: "Pick a plan" };
  const billingEmail = i.billingEmail.trim() ? normalizeEmail(i.billingEmail) : null;
  if (billingEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(billingEmail)) return { ok: false, error: "The billing email is not valid" };
  // One address, one login: not if it already has an account, and not if another customer is still waiting on an invitation sent to it.
  const adminEmail = normalizeEmail(i.adminEmail);
  if (await db.user.findUnique({ where: { email: adminEmail }, select: { id: true } })) return { ok: false, error: "That email already has an account. Use a different email for this customer's first admin." };
  const waiting = await db.invite.findFirst({ where: { email: adminEmail, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } }, select: { consultancy: { select: { name: true } } } });
  if (waiting) return { ok: false, error: `That email already has a pending invitation (for ${waiting.consultancy.name}). Use a different email, or delete that unused customer first.` };
  const created = await db.consultancy.create({ data: { name, plan: i.plan, billingEmail }, select: { id: true } });
  const inv = await issueInvite(db, { consultancyId: created.id, plan: i.plan, invitedById: ownerUserId, email: i.adminEmail, name: i.adminName, role: "ADMIN" });
  if (!inv.ok) {
    await db.consultancy.delete({ where: { id: created.id } }).catch(() => undefined); // nothing else exists yet
    return { ok: false, error: inv.error };
  }
  return { ok: true, consultancyId: created.id, token: inv.token };
}

/** Why a customer cannot be deleted, or null if it can. Only an account nobody has ever used may be deleted; anything else is paused instead. */
export async function deleteBlocker(db: Db, consultancyId: string, ownerEmails = platformOwnerEmails()): Promise<string | null> {
  const c = await db.consultancy.findUnique({ where: { id: consultancyId }, select: { id: true, isDemo: true, _count: { select: { clients: true, billingPayments: true } }, billingSubscription: { select: { id: true } } } });
  if (!c) return "Customer not found";
  if (c.isDemo) return "The demo account cannot be deleted";
  if (await holdsOwner(db, consultancyId, ownerEmails)) return "This is your own account and cannot be deleted";
  if ((await db.user.count({ where: { consultancyId, lastLoginAt: { not: null } } })) > 0) return "Someone has already signed in to this account. Pause it instead of deleting it.";
  if (c._count.clients > 0) return "This account has clients in it. Pause it instead of deleting it.";
  if (c._count.billingPayments > 0 || c.billingSubscription) return "This account has payment records. Pause it instead of deleting it.";
  return null;
}

/** Permanently removes a customer that was added by mistake and never used. The typed name must match, so it cannot be done by accident. */
export async function deleteCustomer(db: Db, consultancyId: string, typedName: string, ownerEmails = platformOwnerEmails()): Promise<Result<{ name: string }>> {
  const blocker = await deleteBlocker(db, consultancyId, ownerEmails);
  if (blocker) return { ok: false, error: blocker };
  const c = await db.consultancy.findUnique({ where: { id: consultancyId }, select: { name: true } });
  if (!c) return { ok: false, error: "Customer not found" };
  if (typedName.trim().toLowerCase() !== c.name.trim().toLowerCase()) return { ok: false, error: "The name you typed does not match. Type the customer's name exactly to delete it." };
  try {
    await db.$transaction([db.retentionRule.deleteMany({ where: { consultancyId } }), db.consultancy.delete({ where: { id: consultancyId } })]);
  } catch {
    return { ok: false, error: "This account has records linked to it, so it could not be deleted. Pause it instead." };
  }
  return { ok: true, name: c.name };
}

/** A consultancy that has a platform owner among its users is the owner's own and is never paused. */
async function holdsOwner(db: Db, consultancyId: string, ownerEmails: string[]): Promise<boolean> {
  if (ownerEmails.length === 0) return false;
  return (await db.user.count({ where: { consultancyId, email: { in: ownerEmails } } })) > 0;
}

export async function suspendCustomer(db: Db, consultancyId: string, reason: string, now = new Date(), ownerEmails = platformOwnerEmails()): Promise<Result<object>> {
  const c = await db.consultancy.findUnique({ where: { id: consultancyId }, select: { id: true, isDemo: true } });
  if (!c) return { ok: false, error: "Customer not found" };
  if (c.isDemo) return { ok: false, error: "The demo account cannot be paused" };
  if (await holdsOwner(db, consultancyId, ownerEmails)) return { ok: false, error: "This is your own account and cannot be paused" };
  await db.consultancy.update({ where: { id: consultancyId }, data: { status: "SUSPENDED", pausedAt: now, pausedReason: reason.trim().slice(0, 300) || null } });
  return { ok: true };
}

export async function reactivateCustomer(db: Db, consultancyId: string): Promise<Result<object>> {
  const c = await db.consultancy.findUnique({ where: { id: consultancyId }, select: { id: true } });
  if (!c) return { ok: false, error: "Customer not found" };
  await db.consultancy.update({ where: { id: consultancyId }, data: { status: "ACTIVE", pausedAt: null, pausedReason: null } });
  return { ok: true };
}

// ---- Razorpay plan, subscription ---------------------------------------------------------------------------------------

/** The Razorpay plan for a Banyanroot plan at today's price, made the first time it is needed. */
export async function ensureRazorpayPlan(db: Db, plan: Plan, opts: RzpOpts = {}): Promise<Result<{ razorpayPlanId: string }>> {
  const amountPaise = planAmountPaise(plan);
  const have = await db.billingRazorpayPlan.findUnique({ where: { plan_amountPaise: { plan, amountPaise } } });
  if (have) return { ok: true, razorpayPlanId: have.razorpayPlanId };
  const made = await createPlan(plan, opts);
  if (!made.ok) return { ok: false, error: made.error };
  await db.billingRazorpayPlan.create({ data: { plan, amountPaise, razorpayPlanId: made.value.id } });
  return { ok: true, razorpayPlanId: made.value.id };
}

/** Starts an auto-debit for a customer and returns Razorpay's hosted page for them to authorise it. */
export async function startAutoDebit(db: Db, consultancyId: string, opts: RzpOpts = {}): Promise<Result<{ authUrl: string }>> {
  if (!razorpayReady(opts.env ?? process.env)) return { ok: false, error: RAZORPAY_BILLING_MISSING };
  const c = await db.consultancy.findUnique({ where: { id: consultancyId }, select: { id: true, plan: true, billingEmail: true, isDemo: true, billingSubscription: { select: { status: true } } } });
  if (!c) return { ok: false, error: "Customer not found" };
  if (c.isDemo) return { ok: false, error: "The demo account is not billed" };
  const live = c.billingSubscription && c.billingSubscription.status !== "CANCELLED";
  if (live) return { ok: false, error: "This customer already has an auto-debit. Cancel it first to start a new one." };
  const p = await ensureRazorpayPlan(db, c.plan, opts);
  if (!p.ok) return p;
  const s = await createSubscription(p.razorpayPlanId, c.id, c.plan, c.billingEmail, opts);
  if (!s.ok) return { ok: false, error: s.error };
  if (!s.value.short_url) return { ok: false, error: "Razorpay did not return an authorisation link. Is Subscriptions switched on in your Razorpay account?" };
  const data = { razorpaySubscriptionId: s.value.id, razorpayPlanId: p.razorpayPlanId, plan: c.plan, status: "CREATED" as const, authUrl: s.value.short_url, currentPeriodEnd: null };
  await db.billingSubscription.upsert({ where: { consultancyId: c.id }, create: { consultancyId: c.id, ...data }, update: data });
  return { ok: true, authUrl: s.value.short_url };
}

export async function cancelAutoDebit(db: Db, consultancyId: string, opts: RzpOpts = {}): Promise<Result<object>> {
  const sub = await db.billingSubscription.findUnique({ where: { consultancyId } });
  if (!sub || sub.status === "CANCELLED") return { ok: false, error: "There is no live auto-debit for this customer" };
  if (sub.status !== "CREATED") {
    if (!razorpayReady(opts.env ?? process.env)) return { ok: false, error: RAZORPAY_BILLING_MISSING };
    const r = await cancelSubscription(sub.razorpaySubscriptionId, opts);
    if (!r.ok) return { ok: false, error: r.error };
  }
  await db.billingSubscription.update({ where: { consultancyId }, data: { status: "CANCELLED", authUrl: null } });
  return { ok: true };
}

/** Changes the plan. A live auto-debit moves to the new amount from its next cycle, or the change is refused and nothing changes. */
export async function changePlan(db: Db, consultancyId: string, planRaw: string, opts: RzpOpts = {}): Promise<Result<{ note?: string }>> {
  if (!isPlan(planRaw)) return { ok: false, error: "Pick a plan" };
  const c = await db.consultancy.findUnique({ where: { id: consultancyId }, select: { id: true, plan: true, billingSubscription: true } });
  if (!c) return { ok: false, error: "Customer not found" };
  if (c.plan === planRaw) return { ok: false, error: "That is already their plan" };
  const sub = c.billingSubscription;
  let note: string | undefined;
  if (sub && sub.status !== "CANCELLED") {
    if (sub.status === "CREATED") {
      note = "Their auto-debit link was made for the old plan and has not been used yet. Cancel it and make a new one.";
    } else {
      if (!razorpayReady(opts.env ?? process.env)) return { ok: false, error: RAZORPAY_BILLING_MISSING };
      const p = await ensureRazorpayPlan(db, planRaw, opts);
      if (!p.ok) return p;
      const r = await changeSubscriptionPlan(sub.razorpaySubscriptionId, p.razorpayPlanId, opts);
      if (!r.ok) return { ok: false, error: `${r.error}. The plan was not changed. You can cancel the auto-debit and make a new one for the new plan.` };
      await db.billingSubscription.update({ where: { consultancyId }, data: { plan: planRaw, razorpayPlanId: p.razorpayPlanId } });
      note = "The auto-debit moves to the new amount from its next cycle.";
    }
  }
  await db.consultancy.update({ where: { id: consultancyId }, data: { plan: planRaw } });
  return { ok: true, note };
}

// ---- the ledger --------------------------------------------------------------------------------------------------------

/** A payment entered by hand. It extends paid-until to the end of the period it covers and clears an overdue flag. */
export async function recordManualPayment(db: Db, consultancyId: string, createdById: string | null, p: ManualPayment): Promise<Result<{ paidUntil: Date }>> {
  const c = await db.consultancy.findUnique({ where: { id: consultancyId }, select: { paidUntil: true } });
  if (!c) return { ok: false, error: "Customer not found" };
  const paidUntil = extendPaidUntil(c.paidUntil, p.periodTo);
  await db.$transaction([
    db.billingPayment.create({ data: { consultancyId, status: "PAID", amountPaise: p.amountPaise, paidOn: p.paidOn, method: p.method, reference: p.reference, periodFrom: p.periodFrom, periodTo: p.periodTo, auto: false, note: p.note, createdById } }),
    db.consultancy.update({ where: { id: consultancyId }, data: { paidUntil, overdueSince: null } }),
  ]);
  return { ok: true, paidUntil };
}

// ---- Razorpay billing events -------------------------------------------------------------------------------------------

export type EventOutcome = { applied: true } | { applied: false; reason: "duplicate" | "unknown" };

const SUB_STATUS: Partial<Record<BillingEventFacts["type"], BillingSubStatus>> = {
  "subscription.authenticated": "AUTHENTICATED", "subscription.activated": "ACTIVE", "subscription.charged": "ACTIVE",
  "subscription.pending": "PENDING", "subscription.halted": "HALTED", "subscription.cancelled": "CANCELLED",
};

/**
 * One billing event from Razorpay. An event id seen before changes nothing (and so does a payment id seen before).
 * Charged: ledger row, paid-until moves on, overdue is cleared. Halted: overdue. Cancelled: overdue unless the paid period is still running.
 */
export async function applyBillingEvent(db: Db, eventId: string, ev: BillingEventFacts, now: Date = new Date()): Promise<EventOutcome> {
  const sub = ev.subscriptionId
    ? await db.billingSubscription.findUnique({ where: { razorpaySubscriptionId: ev.subscriptionId } })
    : ev.consultancyId ? await db.billingSubscription.findUnique({ where: { consultancyId: ev.consultancyId } }) : null;
  if (!sub) return { applied: false, reason: "unknown" };

  return db.$transaction(async (tx: Prisma.TransactionClient): Promise<EventOutcome> => {
    if (await tx.billingEvent.findUnique({ where: { id: eventId } })) return { applied: false, reason: "duplicate" };
    await tx.billingEvent.create({ data: { id: eventId, type: ev.type } });
    const cons = await tx.consultancy.findUniqueOrThrow({ where: { id: sub.consultancyId }, select: { paidUntil: true, overdueSince: true } });

    if (ev.type === "payment.failed") {
      if (ev.paymentId && !(await tx.billingPayment.findUnique({ where: { razorpayPaymentId: ev.paymentId } }))) {
        await tx.billingPayment.create({ data: { consultancyId: sub.consultancyId, status: "FAILED", amountPaise: ev.amountPaise ?? planAmountPaise(sub.plan), paidOn: now, method: "RAZORPAY", reference: ev.paymentId, auto: true, razorpayPaymentId: ev.paymentId, note: ev.failure?.slice(0, 300) ?? null } });
      }
      return { applied: true };
    }

    const status = SUB_STATUS[ev.type]!;
    // A late "authenticated" must not pull a running subscription back.
    const keep = ev.type === "subscription.authenticated" && (sub.status === "ACTIVE" || sub.status === "PENDING" || sub.status === "HALTED");
    await tx.billingSubscription.update({ where: { id: sub.id }, data: { ...(keep ? {} : { status }), ...(ev.currentEnd ? { currentPeriodEnd: ev.currentEnd } : {}), ...(status === "ACTIVE" ? { authUrl: null } : {}) } });

    if (ev.type === "subscription.charged") {
      if (await tx.billingPayment.findUnique({ where: { razorpayPaymentId: ev.paymentId! } })) return { applied: true }; // same payment under another event id
      const until = chargedUntil(ev.currentEnd, cons.paidUntil, now);
      const from = cons.paidUntil && cons.paidUntil.getTime() > now.getTime() ? cons.paidUntil : now;
      await tx.billingPayment.create({ data: { consultancyId: sub.consultancyId, status: "PAID", amountPaise: ev.amountPaise!, paidOn: now, method: "RAZORPAY", reference: ev.paymentId, periodFrom: from, periodTo: until, auto: true, razorpayPaymentId: ev.paymentId } });
      await tx.consultancy.update({ where: { id: sub.consultancyId }, data: { paidUntil: extendPaidUntil(cons.paidUntil, until), overdueSince: null } });
    } else if (ev.type === "subscription.halted") {
      await tx.consultancy.update({ where: { id: sub.consultancyId }, data: { overdueSince: cons.overdueSince ?? now } });
    } else if (ev.type === "subscription.cancelled") {
      const running = cons.paidUntil && cons.paidUntil.getTime() >= now.getTime();
      if (!running) await tx.consultancy.update({ where: { id: sub.consultancyId }, data: { overdueSince: cons.overdueSince ?? now } });
    } else if (ev.type === "subscription.activated") {
      await tx.consultancy.update({ where: { id: sub.consultancyId }, data: { overdueSince: null } });
    }
    return { applied: true };
  });
}
