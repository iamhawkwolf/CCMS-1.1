import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apply = vi.fn(), audit = vi.fn(), subFind = vi.fn();
vi.mock("@/lib/db", () => ({ db: { billingSubscription: { findFirst: (a: unknown) => subFind(a) } } }));
vi.mock("@/lib/audit", () => ({ audit: (...a: unknown[]) => audit(...a) }));
vi.mock("@/lib/owner/service", () => ({ applyBillingEvent: (...a: unknown[]) => apply(...a) }));

import { POST } from "./route";

const SECRET = "billing-secret-xyz";
const body = JSON.stringify({ event: "subscription.charged", payload: { subscription: { entity: { id: "sub_1", current_end: 1_800_000_000 } }, payment: { entity: { id: "pay_1", amount: 249_900 } } } });
const sign = (raw: string, secret = SECRET) => createHmac("sha256", secret).update(raw).digest("hex");
const req = (raw: string, headers: Record<string, string> = {}) => new Request("https://app.test/api/razorpay/billing-webhook", { method: "POST", body: raw, headers });

describe("billing webhook", () => {
  beforeEach(() => { apply.mockReset(); audit.mockReset(); subFind.mockReset().mockResolvedValue({ consultancyId: "c1" }); process.env.RAZORPAY_BILLING_WEBHOOK_SECRET = SECRET; });

  it("is switched off without its own secret, and the payment-link secret does not stand in", async () => {
    delete process.env.RAZORPAY_BILLING_WEBHOOK_SECRET;
    process.env.RAZORPAY_WEBHOOK_SECRET = "other";
    const res = await POST(req(body, { "x-razorpay-signature": sign(body, "other") }));
    expect(res.status).toBe(503);
    expect(apply).not.toHaveBeenCalled();
  });
  it("rejects a missing or wrong signature before reading anything", async () => {
    for (const headers of [{} as Record<string, string>, { "x-razorpay-signature": "deadbeef" }, { "x-razorpay-signature": sign(body, "wrong-secret") }]) {
      expect((await POST(req(body, headers))).status).toBe(401);
    }
    expect((await POST(req("not json at all", { "x-razorpay-signature": sign("tampered") }))).status).toBe(401);
    expect(apply).not.toHaveBeenCalled();
  });
  it("accepts a signed event and passes Razorpay's event id on", async () => {
    apply.mockResolvedValue({ applied: true });
    const res = await POST(req(body, { "x-razorpay-signature": sign(body), "x-razorpay-event-id": "evt_42" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, applied: true });
    expect(apply.mock.calls[0]![1]).toBe("evt_42");
    expect(apply.mock.calls[0]![2]).toMatchObject({ type: "subscription.charged", paymentId: "pay_1" });
    expect(audit).toHaveBeenCalledOnce();
  });
  it("answers a repeat delivery with ok and does not audit it twice", async () => {
    apply.mockResolvedValue({ applied: false, reason: "duplicate" });
    const res = await POST(req(body, { "x-razorpay-signature": sign(body), "x-razorpay-event-id": "evt_42" }));
    expect(await res.json()).toEqual({ ok: true, applied: false, reason: "duplicate" });
    expect(audit).not.toHaveBeenCalled();
  });
  it("derives a stable id from the body when the header is missing", async () => {
    apply.mockResolvedValue({ applied: true });
    await POST(req(body, { "x-razorpay-signature": sign(body) }));
    await POST(req(body, { "x-razorpay-signature": sign(body) }));
    expect(apply.mock.calls[0]![1]).toBe(apply.mock.calls[1]![1]);
    expect(String(apply.mock.calls[0]![1])).toMatch(/^body:[0-9a-f]{64}$/);
  });
  it("acknowledges events it does not handle", async () => {
    const other = JSON.stringify({ event: "payment_link.paid", payload: {} });
    const res = await POST(req(other, { "x-razorpay-signature": sign(other) }));
    expect(await res.json()).toEqual({ ok: true, ignored: true });
    expect(apply).not.toHaveBeenCalled();
  });
});
