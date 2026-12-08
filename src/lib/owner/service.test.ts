import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { RAZORPAY_BILLING_MISSING, parseBillingEvent } from "./rules";
import { applyBillingEvent, recordManualPayment, startAutoDebit, suspendCustomer } from "./service";

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const NOW = d("2026-12-10");

interface Row { [k: string]: unknown }
/** A small in-memory stand-in for the tables the billing code touches. */
function fakeDb(init: { paidUntil?: Date | null; overdueSince?: Date | null; subStatus?: string; isDemo?: boolean; ownerUser?: boolean } = {}) {
  const cons: Row = { id: "c1", plan: "GROWTH", billingEmail: "b@x.in", isDemo: init.isDemo ?? false, status: "ACTIVE", paidUntil: init.paidUntil ?? null, overdueSince: init.overdueSince ?? null };
  const sub: Row = { id: "s1", consultancyId: "c1", razorpaySubscriptionId: "sub_1", plan: "GROWTH", status: init.subStatus ?? "ACTIVE" };
  const events = new Map<string, Row>(), payments: Row[] = [], plans: Row[] = [];
  const db = {
    consultancy: {
      findUnique: vi.fn(async () => ({ ...cons, billingSubscription: sub })),
      findUniqueOrThrow: vi.fn(async () => cons),
      update: vi.fn(async ({ data }: { data: Row }) => Object.assign(cons, data)),
    },
    user: { count: vi.fn(async () => (init.ownerUser ? 1 : 0)) },
    billingSubscription: {
      findUnique: vi.fn(async ({ where }: { where: Row }) => (where.razorpaySubscriptionId === "sub_1" || where.consultancyId === "c1" ? sub : null)),
      update: vi.fn(async ({ data }: { data: Row }) => Object.assign(sub, data)),
      upsert: vi.fn(async () => sub),
    },
    billingEvent: { findUnique: vi.fn(async ({ where }: { where: Row }) => events.get(String(where.id)) ?? null), create: vi.fn(async ({ data }: { data: Row }) => { events.set(String(data.id), data); return data; }) },
    billingPayment: {
      findUnique: vi.fn(async ({ where }: { where: Row }) => payments.find((p) => p.razorpayPaymentId === where.razorpayPaymentId) ?? null),
      create: vi.fn(async ({ data }: { data: Row }) => { payments.push(data); return data; }),
    },
    billingRazorpayPlan: { findUnique: vi.fn(async () => plans[0] ?? null), create: vi.fn(async ({ data }: { data: Row }) => { plans.push(data); return data; }) },
    $transaction: vi.fn(async (arg: unknown) => (typeof arg === "function" ? (arg as (t: unknown) => unknown)(db) : Promise.all(arg as Promise<unknown>[]))),
  };
  return { db: db as unknown as PrismaClient, cons, sub, events, payments, raw: db };
}

const charged = (payId = "pay_1", end = 1_800_000_000) => parseBillingEvent({ event: "subscription.charged", payload: { subscription: { entity: { id: "sub_1", current_end: end } }, payment: { entity: { id: payId, amount: 249_900 } } } })!;
const simple = (event: string) => parseBillingEvent({ event, payload: { subscription: { entity: { id: "sub_1" } } } })!;

describe("charged event", () => {
  it("writes a ledger row and extends paid-until", async () => {
    const f = fakeDb({ paidUntil: d("2026-12-01"), overdueSince: d("2026-12-05") });
    const r = await applyBillingEvent(f.db, "evt_1", charged(), NOW);
    expect(r).toEqual({ applied: true });
    expect(f.payments).toHaveLength(1);
    expect(f.payments[0]).toMatchObject({ status: "PAID", amountPaise: 249_900, method: "RAZORPAY", auto: true, razorpayPaymentId: "pay_1" });
    expect((f.cons.paidUntil as Date).getTime()).toBe(1_800_000_000_000);
    expect(f.cons.overdueSince).toBeNull();
  });
  it("is idempotent on the event id", async () => {
    const f = fakeDb();
    await applyBillingEvent(f.db, "evt_1", charged(), NOW);
    const again = await applyBillingEvent(f.db, "evt_1", charged(), NOW);
    expect(again).toEqual({ applied: false, reason: "duplicate" });
    expect(f.payments).toHaveLength(1);
  });
  it("is idempotent on the payment id, even under a new event id", async () => {
    const f = fakeDb();
    await applyBillingEvent(f.db, "evt_1", charged("pay_1"), NOW);
    const until = f.cons.paidUntil;
    await applyBillingEvent(f.db, "evt_2", charged("pay_1", 1_900_000_000), NOW);
    expect(f.payments).toHaveLength(1);
    expect(f.cons.paidUntil).toEqual(until);
  });
  it("falls back to a month on when Razorpay gives no period end", async () => {
    const f = fakeDb({ paidUntil: d("2026-12-20") });
    await applyBillingEvent(f.db, "evt_1", charged("pay_3", 0), NOW);
    expect(f.cons.paidUntil).toEqual(d("2027-01-20"));
  });
});

describe("failed charges", () => {
  it("halted marks the customer overdue and is never silent about suspending", async () => {
    const f = fakeDb({ paidUntil: d("2027-01-01") });
    await applyBillingEvent(f.db, "evt_h", simple("subscription.halted"), NOW);
    expect(f.sub.status).toBe("HALTED");
    expect(f.cons.overdueSince).toEqual(NOW);
    expect(f.cons.status).toBe("ACTIVE"); // only the owner pauses an account
  });
  it("cancelled marks overdue only when the paid period has run out", async () => {
    const running = fakeDb({ paidUntil: d("2027-01-01") });
    await applyBillingEvent(running.db, "e1", simple("subscription.cancelled"), NOW);
    expect(running.sub.status).toBe("CANCELLED");
    expect(running.cons.overdueSince).toBeNull();
    const lapsed = fakeDb({ paidUntil: d("2026-11-01") });
    await applyBillingEvent(lapsed.db, "e2", simple("subscription.cancelled"), NOW);
    expect(lapsed.cons.overdueSince).toEqual(NOW);
  });
  it("records a failed payment without changing paid-until", async () => {
    const f = fakeDb({ paidUntil: d("2026-12-01") });
    const ev = parseBillingEvent({ event: "payment.failed", payload: { payment: { entity: { id: "pay_f", amount: 249_900, subscription_id: "sub_1", error_description: "Insufficient funds" } } } })!;
    await applyBillingEvent(f.db, "evt_f", ev, NOW);
    expect(f.payments[0]).toMatchObject({ status: "FAILED", razorpayPaymentId: "pay_f", note: "Insufficient funds" });
    expect(f.cons.paidUntil).toEqual(d("2026-12-01"));
  });
  it("a late authenticated event does not pull a running subscription back", async () => {
    const f = fakeDb({ subStatus: "ACTIVE" });
    await applyBillingEvent(f.db, "e1", simple("subscription.authenticated"), NOW);
    expect(f.sub.status).toBe("ACTIVE");
  });
  it("ignores an unknown subscription", async () => {
    const f = fakeDb();
    const ev = parseBillingEvent({ event: "subscription.halted", payload: { subscription: { entity: { id: "sub_other" } } } })!;
    expect(await applyBillingEvent(f.db, "e1", ev, NOW)).toEqual({ applied: false, reason: "unknown" });
  });
});

describe("manual payments", () => {
  it("extend paid-until and clear overdue", async () => {
    const f = fakeDb({ paidUntil: d("2026-11-01"), overdueSince: d("2026-11-20") });
    const r = await recordManualPayment(f.db, "c1", "owner1", { amountPaise: 249_900, paidOn: NOW, method: "UPI", reference: "UTR1", periodFrom: d("2026-12-10"), periodTo: d("2027-01-09"), note: null });
    expect(r).toEqual({ ok: true, paidUntil: d("2027-01-09") });
    expect(f.cons.paidUntil).toEqual(d("2027-01-09"));
    expect(f.cons.overdueSince).toBeNull();
  });
});

describe("pausing", () => {
  it("pauses and keeps the reason", async () => {
    const f = fakeDb();
    expect(await suspendCustomer(f.db, "c1", " unpaid ", NOW, [])).toEqual({ ok: true });
    expect(f.cons).toMatchObject({ status: "SUSPENDED", pausedAt: NOW, pausedReason: "unpaid" });
  });
  it("refuses the demo and the owner's own account", async () => {
    expect((await suspendCustomer(fakeDb({ isDemo: true }).db, "c1", "", NOW, [])).ok).toBe(false);
    const own = fakeDb({ ownerUser: true });
    expect((await suspendCustomer(own.db, "c1", "", NOW, ["me@x.in"])).ok).toBe(false);
    expect(own.cons.status).toBe("ACTIVE");
  });
});

describe("auto-debit set-up", () => {
  const ENV = { RAZORPAY_KEY_ID: "rzp_test_k", RAZORPAY_KEY_SECRET: "sec" };
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  it("works with no keys: says so and never calls out", async () => {
    const f = fakeDb({ subStatus: "CANCELLED" });
    const fetchImpl = vi.fn();
    expect(await startAutoDebit(f.db, "c1", { env: {}, fetchImpl: fetchImpl as never })).toEqual({ ok: false, error: RAZORPAY_BILLING_MISSING });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  it("makes the plan once and returns the hosted link", async () => {
    const f = fakeDb({ subStatus: "CANCELLED" });
    const fetchImpl = vi.fn().mockResolvedValueOnce(reply({ id: "plan_1" })).mockResolvedValueOnce(reply({ id: "sub_9", short_url: "https://rzp.io/i/auth" }));
    const r = await startAutoDebit(f.db, "c1", { env: ENV, fetchImpl: fetchImpl as never });
    expect(r).toEqual({ ok: true, authUrl: "https://rzp.io/i/auth" });
    const calls = fetchImpl.mock.calls.map((c) => [c[0], JSON.parse(String((c[1] as RequestInit).body))]);
    expect(calls[0]).toEqual(["https://api.razorpay.com/v1/plans", expect.objectContaining({ item: expect.objectContaining({ amount: 249_900 }) })]);
    expect(calls[1]![0]).toBe("https://api.razorpay.com/v1/subscriptions");
    expect(calls[1]![1]).toMatchObject({ plan_id: "plan_1", notes: { consultancyId: "c1" } });
    expect(JSON.stringify(fetchImpl.mock.calls)).not.toContain("card");
  });
  it("refuses when a live auto-debit exists", async () => {
    const f = fakeDb({ subStatus: "ACTIVE" });
    const r = await startAutoDebit(f.db, "c1", { env: ENV, fetchImpl: vi.fn() as never });
    expect(r.ok).toBe(false);
  });
});
