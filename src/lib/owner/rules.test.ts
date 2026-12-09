import { describe, expect, it } from "vitest";
import { BILLING_GRACE_DAYS, PLAN_PRICE_PAISE, addMonth, billingWebhookSecret, chargedUntil, extendPaidUntil, paymentStatus, parseBillingEvent, parseManualPayment, planAmountPaise } from "./rules";
import { planRequest, subscriptionRequest } from "./razorpay";

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

describe("plan to amount mapping", () => {
  it("matches docs/pricing.md, in paise", () => {
    expect(planAmountPaise("STARTER")).toBe(99_900);
    expect(planAmountPaise("GROWTH")).toBe(249_900);
    expect(planAmountPaise("PRO")).toBe(499_900);
    expect(PLAN_PRICE_PAISE).toEqual({ STARTER: 99_900, GROWTH: 249_900, PRO: 499_900 });
  });
  it("builds the Razorpay plan and subscription from it", () => {
    expect(planRequest("GROWTH")).toMatchObject({ period: "monthly", interval: 1, item: { amount: 249_900, currency: "INR" } });
    const s = subscriptionRequest("plan_x", "c1", "PRO", "a@b.in");
    expect(s).toMatchObject({ plan_id: "plan_x", notes: { consultancyId: "c1", plan: "PRO" }, customer_notify: 0 });
    expect(JSON.stringify(s)).not.toMatch(/card|vpa|secret/i);
  });
});

describe("payment status", () => {
  const now = d("2026-12-10");
  it("is not tracked with nothing recorded", () => expect(paymentStatus({ paidUntil: null, overdueSince: null }, now).state).toBe("NOT_TRACKED"));
  it("is paid through the paid-until day", () => expect(paymentStatus({ paidUntil: d("2026-12-10"), overdueSince: null }, now).state).toBe("PAID"));
  it("is due inside the grace period and overdue after it", () => {
    expect(paymentStatus({ paidUntil: d("2026-12-05"), overdueSince: null }, now)).toMatchObject({ state: "DUE", daysLate: 5 });
    const late = new Date(d("2026-12-01").getTime() - BILLING_GRACE_DAYS * 86_400_000);
    expect(paymentStatus({ paidUntil: late, overdueSince: null }, now).state).toBe("OVERDUE");
  });
  it("is overdue at once when an auto-debit was halted", () => expect(paymentStatus({ paidUntil: d("2027-01-01"), overdueSince: now }, now).state).toBe("OVERDUE"));
  it("uses a 7 day grace period", () => expect(BILLING_GRACE_DAYS).toBe(7));
});

describe("dates", () => {
  it("adds a month and holds the last day", () => {
    expect(addMonth(d("2026-01-31")).toISOString().slice(0, 10)).toBe("2026-02-28");
    expect(addMonth(d("2026-12-15")).toISOString().slice(0, 10)).toBe("2027-01-15");
  });
  it("never moves paid-until back", () => {
    expect(extendPaidUntil(d("2027-03-01"), d("2027-01-01"))).toEqual(d("2027-03-01"));
    expect(extendPaidUntil(null, d("2027-01-01"))).toEqual(d("2027-01-01"));
  });
  it("trusts Razorpay's period end only when it is in the future", () => {
    const now = d("2026-12-10");
    expect(chargedUntil(d("2027-01-10"), null, now)).toEqual(d("2027-01-10"));
    expect(chargedUntil(null, d("2026-12-20"), now)).toEqual(d("2027-01-20"));
    expect(chargedUntil(d("2026-01-01"), null, now)).toEqual(d("2027-01-10"));
  });
});

describe("manual ledger entry", () => {
  const ok = { amount: "2,499", paidOn: "2026-12-08", method: "UPI", reference: " UTR123 ", periodFrom: "2026-12-08", periodTo: "2027-01-07", note: "" };
  const now = d("2026-12-10");
  it("reads a good entry", () => {
    const r = parseManualPayment(ok, now);
    expect(r).toMatchObject({ ok: true, value: { amountPaise: 249_900, method: "UPI", reference: "UTR123", note: null } });
  });
  it("refuses bad ones", () => {
    for (const bad of [{ amount: "" }, { amount: "0" }, { paidOn: "2026-12-30" }, { method: "CASH" }, { periodTo: "2026-11-01" }, { periodFrom: "" }, { periodTo: "2029-01-01" }]) {
      expect(parseManualPayment({ ...ok, ...bad }, now).ok, JSON.stringify(bad)).toBe(false);
    }
  });
});

describe("billing events", () => {
  const sub = { id: "sub_1", status: "active", current_end: 1_800_000_000, notes: { consultancyId: "c1" } };
  const pay = { id: "pay_1", amount: 249_900 };
  it("reads a charged event", () => {
    const e = parseBillingEvent({ event: "subscription.charged", payload: { subscription: { entity: sub }, payment: { entity: pay } } });
    expect(e).toMatchObject({ type: "subscription.charged", subscriptionId: "sub_1", consultancyId: "c1", paymentId: "pay_1", amountPaise: 249_900 });
    expect(e?.currentEnd?.getTime()).toBe(1_800_000_000_000);
  });
  it("ignores other events and refuses a charge with no payment", () => {
    expect(parseBillingEvent({ event: "payment_link.paid", payload: {} })).toBeNull();
    expect(parseBillingEvent({ event: "subscription.charged", payload: { subscription: { entity: sub } } })).toBeNull();
    expect(parseBillingEvent(null)).toBeNull();
  });
  it("reads a payment.failed event that names the subscription only through the payment", () => {
    const e = parseBillingEvent({ event: "payment.failed", payload: { payment: { entity: { id: "pay_2", amount: 100, subscription_id: "sub_9", error_description: "Insufficient funds" } } } });
    expect(e).toMatchObject({ subscriptionId: "sub_9", failure: "Insufficient funds" });
  });
  it("needs its own secret", () => {
    expect(billingWebhookSecret({})).toBeNull();
    expect(billingWebhookSecret({ RAZORPAY_WEBHOOK_SECRET: "other" })).toBeNull();
    expect(billingWebhookSecret({ RAZORPAY_BILLING_WEBHOOK_SECRET: " s " })).toBe("s");
  });
});
