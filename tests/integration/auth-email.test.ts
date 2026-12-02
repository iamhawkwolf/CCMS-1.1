import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { completeReset, createReset, lookupReset } from "@/lib/auth/reset-service";
import { blockedMs, clear, hit, keyFor } from "@/lib/auth/limits";
import { sendEmail } from "@/lib/email/send";

const NOW = new Date("2026-12-04T10:00:00Z");
const later = (min: number) => new Date(NOW.getTime() + min * 60_000);
const resend = { EMAIL_PROVIDER: "resend", RESEND_API_KEY: "k", EMAIL_FROM: "no-reply@mail.acme.in" };

beforeAll(() => { process.env.APP_URL = "https://app.acme.in"; });
afterAll(async () => { await db.consultancy.deleteMany(); await db.rateLimit.deleteMany(); await db.$disconnect(); });
beforeEach(async () => { await db.consultancy.deleteMany(); await db.rateLimit.deleteMany(); });

async function seed(opts: { demo?: boolean; active?: boolean; email?: string } = {}) {
  const c = await db.consultancy.create({ data: { name: "Acme HR", isDemo: opts.demo ?? false } });
  const u = await db.user.create({ data: { consultancyId: c.id, name: "Asha Rao", email: opts.email ?? "asha@acme.in", passwordHash: await bcrypt.hash("old-password-1", 4), role: "ADMIN", active: opts.active ?? true } });
  return { c, u };
}

describe("password reset", () => {
  it("makes nothing for an unknown, deactivated or demo user", async () => {
    expect(await createReset(db, "nobody@acme.in", NOW)).toBeNull();
    await seed({ active: false });
    expect(await createReset(db, "asha@acme.in", NOW)).toBeNull();
    await db.consultancy.deleteMany();
    await seed({ demo: true });
    expect(await createReset(db, "asha@acme.in", NOW)).toBeNull();
  });

  it("a new request cancels the previous link", async () => {
    await seed();
    const a = (await createReset(db, "Asha@Acme.in", NOW))!;
    const b = (await createReset(db, "asha@acme.in", later(1)))!;
    expect(await lookupReset(db, a.token, later(2))).toEqual({ ok: false, reason: "used" });
    expect(await lookupReset(db, b.token, later(2))).toMatchObject({ ok: true, name: "Asha Rao" });
  });

  it("sets the password once, signs out everywhere, and refuses reuse, weak passwords and expired links", async () => {
    const { u } = await seed();
    const r = (await createReset(db, "asha@acme.in", NOW))!;
    expect(await completeReset(db, r.token, "short", later(1))).toMatchObject({ ok: false });
    expect(await completeReset(db, r.token, "tulip-garden-42", later(61))).toMatchObject({ ok: false }); // expired after an hour
    const ok = await completeReset(db, r.token, "tulip-garden-42", later(5));
    expect(ok.ok).toBe(true);
    const after = await db.user.findUniqueOrThrow({ where: { id: u.id } });
    expect(await bcrypt.compare("tulip-garden-42", after.passwordHash)).toBe(true);
    expect(after.sessionVersion).toBe(u.sessionVersion + 1);
    expect(await completeReset(db, r.token, "another-pass-99", later(6))).toMatchObject({ ok: false }); // single use
  });

  it("two simultaneous uses of one link: exactly one wins", async () => {
    await seed();
    const r = (await createReset(db, "asha@acme.in", NOW))!;
    const [a, b] = await Promise.all([completeReset(db, r.token, "tulip-garden-42", later(1)), completeReset(db, r.token, "tulip-garden-43", later(1))]);
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
  });
});

describe("attempt limits", () => {
  it("locks after ten wrong tries and unlocks on clear", async () => {
    for (let i = 0; i < 9; i++) await hit("loginEmail", "Asha@acme.in", NOW);
    expect(await blockedMs([keyFor("loginEmail", "asha@acme.in")], NOW)).toBe(0);
    expect(await hit("loginEmail", "asha@acme.in", NOW)).toBeGreaterThan(0);
    expect(await blockedMs([keyFor("loginEmail", "ASHA@acme.in")], later(1))).toBeGreaterThan(0); // same key, any capitals
    expect(await blockedMs([keyFor("loginEmail", "asha@acme.in")], later(16))).toBe(0); // lock over
    await clear("loginEmail", "asha@acme.in");
    expect(await db.rateLimit.count()).toBe(0);
  });
});

describe("sendEmail", () => {
  const content = { kind: "test", name: "Asha" } as const;
  const okFetch = (id: string): typeof fetch => (async () => new Response(JSON.stringify({ id }), { status: 200 })) as typeof fetch;

  it("sends through the provider, logs the id, and stores no message body", async () => {
    const { c } = await seed();
    const out = await sendEmail({ consultancyId: c.id, to: "Client@Real-Corp.in", content }, { env: resend, fetchImpl: okFetch("em_1") });
    expect(out).toMatchObject({ ok: true, status: "SENT" });
    const row = await db.emailLog.findFirstOrThrow();
    expect(row).toMatchObject({ to: "client@real-corp.in", template: "test", status: "SENT", providerMessageId: "em_1", provider: "resend" });
    expect(Object.keys(row)).not.toContain("body");
  });

  it("never sends for a demo consultancy or a reserved address", async () => {
    const demo = await seed({ demo: true });
    let called = 0;
    const spy = (async () => { called++; return new Response("{}", { status: 200 }); }) as unknown as typeof fetch;
    expect((await sendEmail({ consultancyId: demo.c.id, to: "real@gmail.com", content }, { env: resend, fetchImpl: spy })).status).toBe("DEMO");
    const real = await db.consultancy.create({ data: { name: "Real" } });
    expect((await sendEmail({ consultancyId: real.id, to: "someone@acme.example", content }, { env: resend, fetchImpl: spy })).status).toBe("DEMO");
    expect(called).toBe(0);
  });

  it("does not send again to an address that bounced", async () => {
    const { c } = await seed();
    await db.emailLog.create({ data: { consultancyId: c.id, to: "gone@real-corp.in", template: "test", subject: "x", status: "BOUNCED", provider: "resend" } });
    const out = await sendEmail({ consultancyId: c.id, to: "gone@real-corp.in", content }, { env: resend, fetchImpl: okFetch("em_2") });
    expect(out).toMatchObject({ ok: false, status: "SUPPRESSED" });
  });

  it("retries once on a temporary failure, and logs a hard failure", async () => {
    const { c } = await seed();
    let n = 0;
    const flaky = (async () => (++n === 1 ? new Response("{}", { status: 503 }) : new Response(JSON.stringify({ id: "em_3" }), { status: 200 }))) as unknown as typeof fetch;
    expect(await sendEmail({ consultancyId: c.id, to: "a@real-corp.in", content }, { env: resend, fetchImpl: flaky })).toMatchObject({ ok: true, status: "SENT" });
    expect((await db.emailLog.findFirstOrThrow({ where: { providerMessageId: "em_3" } })).attempts).toBe(2);
    const bad = (async () => new Response(JSON.stringify({ message: "domain not verified" }), { status: 403 })) as unknown as typeof fetch;
    const out = await sendEmail({ consultancyId: c.id, to: "b@real-corp.in", content }, { env: resend, fetchImpl: bad });
    expect(out).toMatchObject({ ok: false, status: "FAILED" });
    expect(out.error).toMatch(/domain not verified/);
  });

  it("says plainly when a real provider is chosen but not set up", async () => {
    const { c } = await seed();
    const out = await sendEmail({ consultancyId: c.id, to: "a@real-corp.in", content }, { env: { EMAIL_PROVIDER: "resend" } });
    expect(out).toMatchObject({ ok: false, status: "FAILED" });
    expect(out.error).toMatch(/RESEND_API_KEY/);
  });
});
