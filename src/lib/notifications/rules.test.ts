import { describe, expect, it } from "vitest";
import { TEMPLATES } from "@/lib/whatsapp/templates";
import { DEFAULT_PREFS } from "@/lib/portal/prefs";
import { KINDS, decide, explainError, kindOf, nextHourAt, templatesOfKind } from "./rules";
import { makeUnsubToken, readUnsubToken } from "./optout";

const prefs = (over: Partial<typeof DEFAULT_PREFS> = {}) => ({ ...DEFAULT_PREFS, ...over });
// 2026-12-07 23:30 IST is 18:00 UTC; 03:00 IST is 21:30 UTC the day before.
const at = (utc: string) => new Date(utc);

describe("nextHourAt", () => {
  it("finds the next time the clock in India reads that hour", () => {
    expect(nextHourAt(at("2026-12-07T18:00:00Z"), 7).toISOString()).toBe("2026-12-08T01:30:00.000Z"); // 23:30 IST -> 07:00 IST next day
    expect(nextHourAt(at("2026-12-07T21:30:00Z"), 7).toISOString()).toBe("2026-12-08T01:30:00.000Z"); // 03:00 IST -> 07:00 IST same day
    expect(nextHourAt(at("2026-12-08T01:30:00Z"), 7).toISOString()).toBe("2026-12-09T01:30:00.000Z"); // exactly 07:00 -> tomorrow
  });
});

describe("decide", () => {
  const now = at("2026-12-07T18:00:00Z"); // 23:30 IST
  const base = { template: "task_assigned", prefs: prefs(), optedOut: false, now };
  it("never holds or drops an in-app notice", () => {
    expect(decide({ ...base, channel: "IN_APP", prefs: prefs({ emailOn: false, quietStart: 21, quietEnd: 7 }), optedOut: true })).toEqual({ action: "send" });
  });
  it("sends to someone without a login unless they opted out", () => {
    expect(decide({ ...base, channel: "EMAIL", prefs: null })).toEqual({ action: "send" });
    expect(decide({ ...base, channel: "EMAIL", prefs: null, optedOut: true })).toMatchObject({ action: "skip", reason: expect.stringMatching(/unsubscribed/) });
    expect(decide({ ...base, channel: "WHATSAPP", prefs: null, optedOut: true })).toMatchObject({ action: "skip", reason: expect.stringMatching(/STOP/) });
  });
  it("drops a channel the person turned off and a message they muted", () => {
    expect(decide({ ...base, channel: "EMAIL", prefs: prefs({ emailOn: false }) })).toMatchObject({ action: "skip" });
    expect(decide({ ...base, channel: "WHATSAPP", prefs: prefs({ whatsappOn: false }) })).toMatchObject({ action: "skip" });
    expect(decide({ ...base, channel: "WHATSAPP", prefs: prefs({ emailOn: false }) })).toEqual({ action: "send" });
    expect(decide({ ...base, channel: "EMAIL", prefs: prefs({ mutedTemplates: ["task_assigned"] }) })).toMatchObject({ action: "skip", reason: expect.stringMatching(/muted/) });
  });
  it("holds a message until quiet hours end", () => {
    const d = decide({ ...base, channel: "EMAIL", prefs: prefs({ quietStart: 21, quietEnd: 7 }) });
    expect(d).toMatchObject({ action: "defer" });
    if (d.action === "defer") expect(d.until.toISOString()).toBe("2026-12-08T01:30:00.000Z");
    expect(decide({ ...base, channel: "EMAIL", prefs: prefs({ quietStart: 1, quietEnd: 5 }) })).toEqual({ action: "send" });
  });
});

describe("explainError", () => {
  it("says what happened and whether a retry can help", () => {
    expect(explainError("WHATSAPP", "WhatsApp provider not configured")).toMatchObject({ retryable: true, fix: expect.stringMatching(/notifications-setup/) });
    expect(explainError("WHATSAPP", "Invalid phone number")).toMatchObject({ retryable: false });
    expect(explainError("EMAIL", "This address bounced before")).toMatchObject({ retryable: false });
    expect(explainError("WHATSAPP", "WhatsApp 132001: Template name does not exist in the translation")).toMatchObject({ what: expect.stringMatching(/template/i), retryable: true });
    expect(explainError("WHATSAPP", "(#131026) Message undeliverable")).toMatchObject({ what: expect.stringMatching(/not on WhatsApp/), retryable: false });
    expect(explainError("EMAIL", "fetch failed")).toMatchObject({ retryable: true });
    expect(explainError("EMAIL", "HTTP 401 Unauthorized")).toMatchObject({ what: expect.stringMatching(/refused our key/) });
    expect(explainError("EMAIL", null).what).toMatch(/No reason/);
    expect(explainError("EMAIL", "something odd").what).toBe("something odd");
  });
});

describe("kinds", () => {
  it("groups every WhatsApp template and keeps unknown ones under other", () => {
    for (const k of Object.keys(TEMPLATES)) expect(KINDS).toContain(kindOf(k));
    expect(kindOf("nope")).toBe("other");
    expect(templatesOfKind("billing")).toContain("invoice_overdue");
  });
});

describe("unsubscribe links", () => {
  const secret = "a-test-secret-of-16+chars";
  it("round-trips an address and ignores case and spaces", () => {
    expect(readUnsubToken(makeUnsubToken(" Priya@Example.in ", secret), secret)).toBe("priya@example.in");
  });
  it("rejects a forged, altered or foreign token", () => {
    const t = makeUnsubToken("a@x.in", secret);
    expect(readUnsubToken(t, "another-secret-16-chars")).toBeNull();
    expect(readUnsubToken(t.replace(/.$/, (c) => (c === "A" ? "B" : "A")), secret)).toBeNull();
    const [, sig] = t.split(".");
    expect(readUnsubToken(`${Buffer.from("b@x.in").toString("base64url")}.${sig}`, secret)).toBeNull();
    expect(readUnsubToken("garbage", secret)).toBeNull();
    expect(readUnsubToken("", secret)).toBeNull();
  });
});

describe("WhatsApp templates are fit to submit to Meta", () => {
  for (const [key, t] of Object.entries(TEMPLATES)) {
    it(`${key}: placeholders match the parameters, none at the very start or end`, () => {
      const found = [...t.body.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]));
      expect(found.sort((a, b) => a - b)).toEqual(t.params.map((_, i) => i + 1));
      expect(t.body.trimStart().startsWith("{{")).toBe(false);
      expect(t.body.trimEnd().endsWith("}}")).toBe(false);
      expect(t.body.length).toBeLessThanOrEqual(1024);
      expect(t.metaName).toMatch(/^ccms_[a-z0-9_]+$/);
    });
  }
  it("uses each name only once", () => {
    const names = Object.values(TEMPLATES).map((t) => t.metaName);
    expect(new Set(names).size).toBe(names.length);
  });
});
