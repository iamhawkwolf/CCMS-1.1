import { describe, expect, it } from "vitest";
import { INVITE_TTL_DAYS, hashToken, inviteExpiry, inviteState, isStaffRole, newToken, seatMessage, staffSeatCheck } from "./invites";

const now = new Date("2026-12-02T10:00:00Z");
const later = new Date(now.getTime() + 60_000);
const earlier = new Date(now.getTime() - 60_000);

describe("invite tokens", () => {
  it("makes long, unique, URL-safe tokens", () => {
    const a = newToken();
    const b = newToken();
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThanOrEqual(43);
    expect(a).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it("hashes deterministically and never returns the token itself", () => {
    const t = newToken();
    expect(hashToken(t)).toBe(hashToken(t));
    expect(hashToken(t)).not.toContain(t);
    expect(hashToken(t)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(t)).not.toBe(hashToken(newToken()));
  });

  it("expires after the configured number of days", () => {
    expect(inviteExpiry(now).getTime() - now.getTime()).toBe(INVITE_TTL_DAYS * 24 * 60 * 60_000);
  });
});

describe("inviteState", () => {
  it("is pending before expiry", () => expect(inviteState({ acceptedAt: null, revokedAt: null, expiresAt: later }, now)).toBe("pending"));
  it("is expired at and after the expiry time", () => {
    expect(inviteState({ acceptedAt: null, revokedAt: null, expiresAt: now }, now)).toBe("expired");
    expect(inviteState({ acceptedAt: null, revokedAt: null, expiresAt: earlier }, now)).toBe("expired");
  });
  it("accepted wins over everything, revoked wins over expired", () => {
    expect(inviteState({ acceptedAt: earlier, revokedAt: earlier, expiresAt: earlier }, now)).toBe("accepted");
    expect(inviteState({ acceptedAt: null, revokedAt: earlier, expiresAt: earlier }, now)).toBe("revoked");
  });
});

describe("staff seats", () => {
  it("counts admins and consultants, not client users", () => {
    expect(isStaffRole("ADMIN")).toBe(true);
    expect(isStaffRole("CONSULTANT")).toBe(true);
    expect(isStaffRole("CLIENT_USER")).toBe(false);
  });
  it("Starter allows one team member, so the admin alone fills it", () => {
    expect(staffSeatCheck("STARTER", 0).ok).toBe(true);
    expect(staffSeatCheck("STARTER", 1)).toEqual({ ok: false, limit: 1 });
  });
  it("Growth allows three; Pro is unlimited", () => {
    expect(staffSeatCheck("GROWTH", 2).ok).toBe(true);
    expect(staffSeatCheck("GROWTH", 3).ok).toBe(false);
    expect(staffSeatCheck("PRO", 500)).toEqual({ ok: true, limit: null });
  });
  it("words the limit message in singular and plural", () => {
    expect(seatMessage(1)).toBe("Your plan allows 1 team member. Upgrade to add more.");
    expect(seatMessage(3)).toBe("Your plan allows 3 team members. Upgrade to add more.");
  });
});
