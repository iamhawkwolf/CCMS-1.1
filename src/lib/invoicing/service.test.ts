import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import type { Ctx } from "@/lib/auth/context";
import { RAZORPAY_MISSING } from "./rules";
import { createRazorpayLink, issueCreditNote, savePlan, voidDraft } from "./service";

const ctx = (role: "ADMIN" | "CONSULTANT"): Ctx => ({ userId: "u1", name: "A", email: "a@x.test", role, consultancyId: "c1", consultancyName: "C", plan: "PRO", isDemo: false, clientId: null });
const ENV = { RAZORPAY_KEY_ID: "rzp_test_key", RAZORPAY_KEY_SECRET: "secret" };

function fakeDb(status = "SENT") {
  const invoice = { id: "inv1", number: "INV/1", status, clientId: "cl1", razorpayLinkId: null as string | null, totalPaise: 118_000, tdsPaise: 0, client: { name: "Acme" }, lines: [{}], payments: [], creditNotes: [], consultancy: { state: "KA" } };
  const update = vi.fn(async () => ({}));
  const db = { invoice: { findFirst: vi.fn(async () => invoice), update }, clientContact: { findFirst: vi.fn(async () => ({ email: "a@acme.test", phone: "+919876543210" })) } } as unknown as PrismaClient;
  return { db, update };
}
const reply = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

describe("Razorpay link", () => {
  it("fails clearly when the keys are missing and never calls out", async () => {
    const { db } = fakeDb();
    const fetchImpl = vi.fn();
    const r = await createRazorpayLink(db, ctx("ADMIN"), "inv1", { env: {}, fetchImpl: fetchImpl as never });
    expect(r).toEqual({ ok: false, error: RAZORPAY_MISSING });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  it("creates the link for the balance and stores it", async () => {
    const { db, update } = fakeDb();
    const f = reply(200, { id: "plink_1", short_url: "https://rzp.io/i/abc" });
    const r = await createRazorpayLink(db, ctx("ADMIN"), "inv1", { env: ENV, fetchImpl: f as never });
    expect(r).toEqual({ ok: true, url: "https://rzp.io/i/abc" });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.razorpay.com/v1/payment_links");
    expect(JSON.parse(String(init.body))).toMatchObject({ amount: 118_000, currency: "INR", reference_id: "inv1" });
    expect((init.headers as Record<string, string>).Authorization).toBe(`Basic ${Buffer.from("rzp_test_key:secret").toString("base64")}`);
    expect(update).toHaveBeenCalledWith({ where: { id: "inv1" }, data: { razorpayLinkId: "plink_1", paymentLinkUrl: "https://rzp.io/i/abc" } });
  });
  it("reports a refusal and stores nothing", async () => {
    const { db, update } = fakeDb();
    const r = await createRazorpayLink(db, ctx("ADMIN"), "inv1", { env: ENV, fetchImpl: reply(400, { error: { description: "Amount too small" } }) as never });
    expect(r).toEqual({ ok: false, error: "Razorpay refused the link: Amount too small" });
    expect(update).not.toHaveBeenCalled();
  });
  it("copes with the network being down", async () => {
    const { db } = fakeDb();
    const r = await createRazorpayLink(db, ctx("ADMIN"), "inv1", { env: ENV, fetchImpl: vi.fn(async () => { throw new Error("offline"); }) as never });
    expect(r.ok).toBe(false);
  });
  it("makes no link for a draft", async () => {
    const { db } = fakeDb("DRAFT");
    const r = await createRazorpayLink(db, ctx("ADMIN"), "inv1", { env: ENV, fetchImpl: reply(200, {}) as never });
    expect(r.ok).toBe(false);
  });
});

describe("admin only", () => {
  const db = {} as PrismaClient;
  it("keeps fees, credit notes and cancellations with admins", async () => {
    expect((await savePlan(db, ctx("CONSULTANT"), "cl1", {} as never))).toMatchObject({ ok: false, error: expect.stringMatching(/admin/i) });
    expect((await issueCreditNote(db, ctx("CONSULTANT"), "inv1", { subtotalPaise: 100, reason: "x", full: false }))).toMatchObject({ ok: false, error: expect.stringMatching(/admin/i) });
    expect((await voidDraft(db, ctx("CONSULTANT"), "inv1", "mistake"))).toMatchObject({ ok: false, error: expect.stringMatching(/admin/i) });
  });
});
