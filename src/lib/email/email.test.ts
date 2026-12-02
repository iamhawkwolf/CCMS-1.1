import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { addressOf, emailConfig, fromHeader, getProvider } from "./provider";
import { esc, onColor, renderEmail, safeUrl, type Brand } from "./render";
import { shouldApply, statusForEvent, verifySvix } from "./webhook";

const brand: Brand = { name: "Acme <HR> & Co", logoUrl: "https://app.example.in/api/logo/c1?v=1", color: "#1463c8", contactEmail: "help@acme.in" };

describe("emailConfig", () => {
  it("defaults to the console provider, always ready", () => {
    expect(emailConfig({})).toMatchObject({ provider: "console", ready: true });
  });
  it("needs a key and a valid From for Resend, and names what is missing", () => {
    expect(emailConfig({ EMAIL_PROVIDER: "resend" })).toMatchObject({ provider: "resend", ready: false, missing: ["RESEND_API_KEY", "EMAIL_FROM"] });
    expect(emailConfig({ EMAIL_PROVIDER: "resend", RESEND_API_KEY: "k", EMAIL_FROM: "Banyanroot <no-reply@mail.acme.in>" })).toMatchObject({ ready: true, fromAddress: "no-reply@mail.acme.in" });
    expect(emailConfig({ EMAIL_PROVIDER: "resend", RESEND_API_KEY: "k", EMAIL_FROM: "not an address" }).ready).toBe(false);
  });
});

describe("headers", () => {
  it("parses addresses", () => {
    expect(addressOf("a@b.in")).toBe("a@b.in");
    expect(addressOf('"X" <a@b.in>')).toBe("a@b.in");
    expect(addressOf("a@b")).toBeNull();
  });
  it("cannot be broken out of by a display name", () => {
    const h = fromHeader("n@x.in", 'Evil"\r\nBcc: spy@x.in <z@z.z>');
    expect(h).not.toMatch(/[\r\n]/);
    expect(h.match(/"/g)!.length).toBe(2);
    expect(h.endsWith("<n@x.in>")).toBe(true);
  });
});

describe("providers", () => {
  const ok = (id: string): typeof fetch => (async () => new Response(JSON.stringify({ id }), { status: 200 })) as typeof fetch;
  const fail = (status: number): typeof fetch => (async () => new Response(JSON.stringify({ message: "nope" }), { status })) as typeof fetch;
  const msg = { to: "a@b.in", subject: "s", html: "<p>h</p>", text: "t" };
  const env = { EMAIL_PROVIDER: "resend", RESEND_API_KEY: "k", EMAIL_FROM: "n@x.in" };

  it("console provider sends nothing and says so", async () => {
    const p = getProvider({});
    expect("send" in p && (await p.send(msg))).toMatchObject({ ok: true, logged: true });
  });
  it("reports an unready real provider instead of pretending", () => {
    expect(getProvider({ EMAIL_PROVIDER: "resend" })).toEqual({ notReady: ["RESEND_API_KEY", "EMAIL_FROM"] });
  });
  it("Resend: success returns the message id and posts the right body", async () => {
    let seen: { url: string; body: Record<string, unknown>; auth: string | null } | undefined;
    const f = (async (url: string, init: RequestInit) => { seen = { url, body: JSON.parse(String(init.body)), auth: new Headers(init.headers).get("authorization") }; return new Response(JSON.stringify({ id: "em_1" }), { status: 200 }); }) as unknown as typeof fetch;
    const p = getProvider(env, f);
    expect("send" in p && (await p.send({ ...msg, fromName: "Acme", replyTo: "r@acme.in" }))).toEqual({ ok: true, id: "em_1" });
    expect(seen).toMatchObject({ url: "https://api.resend.com/emails", auth: "Bearer k", body: { from: '"Acme" <n@x.in>', to: ["a@b.in"], reply_to: "r@acme.in" } });
  });
  it("Resend: 429 and 5xx are transient, 422 is not, a network error is transient", async () => {
    for (const [status, transient] of [[429, true], [503, true], [422, false], [401, false]] as const) {
      const p = getProvider(env, fail(status));
      expect("send" in p && (await p.send(msg))).toMatchObject({ ok: false, transient });
    }
    const boom = (async () => { throw new Error("socket hang up"); }) as unknown as typeof fetch;
    const p = getProvider(env, boom);
    expect("send" in p && (await p.send(msg))).toMatchObject({ ok: false, transient: true, error: "socket hang up" });
    expect("send" in getProvider(env, ok("x"))).toBe(true);
  });
});

describe("renderEmail", () => {
  it("escapes everything dynamic and keeps the brand", () => {
    const r = renderEmail({ kind: "invite", inviteeName: '<script>alert(1)</script>', inviterName: "Sam", roleLabel: "a consultant", clientName: null, url: "https://app.example.in/invite/abc", days: 7 }, brand);
    expect(r.html).not.toContain("<script>");
    expect(r.html).toContain("&lt;script&gt;");
    expect(r.html).toContain("Acme &lt;HR&gt; &amp; Co");
    expect(r.html).toContain("#1463c8");
    expect(r.html).toContain("https://app.example.in/api/logo/c1?v=1");
    expect(r.subject).toBe("Acme <HR> & Co has invited you to Banyanroot"); // subjects are plain text, not HTML
    expect(r.text).toContain("https://app.example.in/invite/abc");
  });
  it("drops links that are not http(s)", () => {
    const r = renderEmail({ kind: "notice", title: "Hi", body: "b", url: "javascript:alert(1)", label: null }, brand);
    expect(r.html).not.toContain("javascript:");
    expect(r.text).not.toContain("javascript:");
  });
  it("falls back to the name and the standard blue without a logo or colour", () => {
    const r = renderEmail({ kind: "test", name: "Asha" }, { name: "Acme", logoUrl: null, color: "red" });
    expect(r.html).not.toContain("<img");
    expect(r.html).toContain("#458eec");
  });
  it("reset and changed-password emails say what to do", () => {
    const r = renderEmail({ kind: "password_reset", name: "Asha", url: "https://x.in/reset/t", minutes: 60 }, brand);
    expect(r.text).toMatch(/expires in 60 minutes/);
    expect(r.text).toMatch(/did not ask for this/);
    expect(renderEmail({ kind: "password_changed", name: "Asha", signInUrl: "https://x.in/login" }, brand).subject).toMatch(/changed/);
  });
});

describe("helpers", () => {
  it("esc and safeUrl", () => {
    expect(esc(`<a href="x">'&`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;");
    expect(safeUrl("https://a.in/x")).toBe("https://a.in/x");
    expect(safeUrl("ftp://a.in")).toBeNull();
    expect(safeUrl("not a url")).toBeNull();
  });
  it("picks readable button text", () => {
    expect(onColor("#ffffff")).toBe("#060b0b");
    expect(onColor("#0b1f3a")).toBe("#ffffff");
  });
});

describe("webhook", () => {
  const secretBytes = Buffer.from("super-secret-key-bytes");
  const secret = "whsec_" + secretBytes.toString("base64");
  const sign = (id: string, ts: string, body: string) => "v1," + createHmac("sha256", secretBytes).update(`${id}.${ts}.${body}`).digest("base64");
  const now = Date.UTC(2026, 11, 4, 10, 0, 0);
  const ts = String(Math.floor(now / 1000));

  it("accepts a correct signature, including when several are listed", () => {
    const body = '{"type":"email.bounced"}';
    expect(verifySvix(secret, { id: "m1", timestamp: ts, signature: sign("m1", ts, body) }, body, now)).toBe(true);
    expect(verifySvix(secret, { id: "m1", timestamp: ts, signature: `v1,AAAA ${sign("m1", ts, body)}` }, body, now)).toBe(true);
  });
  it("rejects a changed body, a wrong key, a stale timestamp and missing headers", () => {
    const body = '{"a":1}';
    const good = sign("m1", ts, body);
    expect(verifySvix(secret, { id: "m1", timestamp: ts, signature: good }, '{"a":2}', now)).toBe(false);
    expect(verifySvix("whsec_" + Buffer.from("other").toString("base64"), { id: "m1", timestamp: ts, signature: good }, body, now)).toBe(false);
    expect(verifySvix(secret, { id: "m1", timestamp: ts, signature: good }, body, now + 10 * 60_000)).toBe(false);
    expect(verifySvix(secret, { id: null, timestamp: ts, signature: good }, body, now)).toBe(false);
  });
  it("maps events and never lets a delivery overwrite a bounce", () => {
    expect(statusForEvent("email.bounced")).toBe("BOUNCED");
    expect(statusForEvent("email.opened")).toBeNull();
    expect(shouldApply("SENT", "DELIVERED")).toBe(true);
    expect(shouldApply("BOUNCED", "DELIVERED")).toBe(false);
    expect(shouldApply("DELIVERED", "COMPLAINED")).toBe(true);
  });
});

import { isReservedAddress } from "./send";
describe("reserved addresses", () => {
  it("blocks addresses that can never be real mailboxes", () => {
    for (const a of ["x@demo.test", "x@acme.example", "x@example.com", "x@sub.example.org", "x@host.invalid", "x@localhost"]) expect(isReservedAddress(a)).toBe(true);
    for (const a of ["x@gmail.com", "x@acme.in", "x@testing.in", "x@examples.in"]) expect(isReservedAddress(a)).toBe(false);
  });
});
