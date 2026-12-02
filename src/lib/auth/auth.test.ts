import { describe, expect, it } from "vitest";
import { POLICIES, ipFromForwarded, lockMessage, lockedForMs, registerHit, waitLabel, type LimitState } from "./ratelimit";
import { checkPassword } from "./password";
import { resetExpiry, resetState, RESET_TTL_MINUTES } from "./reset";

const t0 = new Date("2026-12-04T10:00:00Z");
const at = (min: number) => new Date(t0.getTime() + min * 60_000);
const P = POLICIES.loginEmail; // 10 hits in 15 minutes locks for 15 minutes

const hits = (n: number, start = t0, every = 0.1): LimitState | null => {
  let s: LimitState | null = null;
  for (let i = 0; i < n; i++) s = registerHit(s, new Date(start.getTime() + i * every * 60_000), P);
  return s;
};

describe("registerHit", () => {
  it("counts up and does not lock before the limit", () => {
    const s = hits(9)!;
    expect(s.count).toBe(9);
    expect(s.lockedUntil).toBeNull();
  });
  it("locks on the tenth hit for the lock period", () => {
    const s = hits(10)!;
    expect(s.lockedUntil).not.toBeNull();
    expect(lockedForMs(s, new Date(t0.getTime() + 0.9 * 60_000))).toBeGreaterThan(14 * 60_000);
  });
  it("stays locked, and more hits do not extend the lock", () => {
    const locked = hits(10)!;
    const more = registerHit(locked, at(3), P);
    expect(more.lockedUntil).toEqual(locked.lockedUntil);
    expect(lockedForMs(more, at(3))).toBeGreaterThan(0);
  });
  it("is free again after the lock ends, and the next failure starts a fresh count", () => {
    const locked = hits(10)!;
    const later = at(20);
    expect(lockedForMs(locked, later)).toBe(0);
    expect(registerHit(locked, later, P)).toMatchObject({ count: 1, lockedUntil: null });
  });
  it("forgets old failures once the window has passed", () => {
    const s = hits(5)!;
    expect(registerHit(s, at(16), P)).toMatchObject({ count: 1 });
  });
  it("a first hit on nothing is count 1", () => {
    expect(registerHit(null, t0, P)).toMatchObject({ count: 1, lockedUntil: null });
  });
  it("a policy with max 3 locks on the third", () => {
    let s: LimitState | null = null;
    for (let i = 0; i < 3; i++) s = registerHit(s, at(i), POLICIES.resetEmail);
    expect(s!.lockedUntil).not.toBeNull();
  });
});

describe("messages", () => {
  it("says how long to wait in plain words", () => {
    expect(waitLabel(10_000)).toBe("a few seconds");
    expect(waitLabel(60_000)).toBe("1 minute");
    expect(waitLabel(14.2 * 60_000)).toBe("15 minutes");
    expect(waitLabel(60 * 60_000)).toBe("60 minutes");
    expect(waitLabel(2 * 60 * 60_000)).toBe("about 2 hours");
    expect(lockMessage(15 * 60_000)).toBe("Too many attempts. Try again in 15 minutes.");
  });
  it("reads the first forwarded address and ignores junk", () => {
    expect(ipFromForwarded("203.0.113.5, 10.0.0.1")).toBe("203.0.113.5");
    expect(ipFromForwarded("2001:db8::1")).toBe("2001:db8::1");
    expect(ipFromForwarded("<script>")).toBeNull();
    expect(ipFromForwarded(null)).toBeNull();
  });
});

describe("checkPassword", () => {
  it("accepts a reasonable password", () => expect(checkPassword("tulip-garden-42", "a@b.in")).toBeNull());
  it("rejects short, common, email-like and repeated passwords", () => {
    expect(checkPassword("short")).toMatch(/at least 8/);
    expect(checkPassword("Password123")).toMatch(/too common/);
    expect(checkPassword("asha.rao@acme.in", "asha.rao@acme.in")).toMatch(/email/);
    expect(checkPassword("asha.rao12", "asha.rao12@acme.in")).toMatch(/email/); // same as the part before the @
    expect(checkPassword("asha.rao12", "asha.rao@acme.in")).toBeNull();
    expect(checkPassword("aaaaaaaaa")).toMatch(/repeated/);
  });
});

describe("reset links", () => {
  it("expire after the time to live", () => {
    expect(resetExpiry(t0).getTime() - t0.getTime()).toBe(RESET_TTL_MINUTES * 60_000);
    expect(resetState({ usedAt: null, expiresAt: at(30) }, t0)).toBe("valid");
    expect(resetState({ usedAt: null, expiresAt: at(30) }, at(31))).toBe("expired");
    expect(resetState({ usedAt: t0, expiresAt: at(30) }, t0)).toBe("used");
  });
});
