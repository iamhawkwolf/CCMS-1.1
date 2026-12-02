import { describe, expect, it } from "vitest";
import { CLIENT_STAGES, packLink, packState } from "./share-pack";
import { verifyToken } from "@/lib/auth/tokens";

const now = new Date("2026-12-10T06:00:00Z");

describe("packState", () => {
  it("is live until revoked or expired", () => {
    expect(packState({ expiresAt: null, revokedAt: null }, now)).toBe("live");
    expect(packState({ expiresAt: new Date("2026-12-11T00:00:00Z"), revokedAt: null }, now)).toBe("live");
    expect(packState({ expiresAt: new Date("2026-12-10T06:00:00Z"), revokedAt: null }, now)).toBe("expired");
    expect(packState({ expiresAt: null, revokedAt: now }, now)).toBe("revoked");
    expect(packState({ expiresAt: new Date("2026-12-01T00:00:00Z"), revokedAt: now }, now)).toBe("revoked");
  });
});

describe("pack links", () => {
  it("carry a signed token for that pack only", () => {
    const link = packLink("https://app.example.com", "cmpackid1234567890abcdef");
    const token = link.split("/p/")[1]!;
    expect(verifyToken("pack", token)).toBe("cmpackid1234567890abcdef");
    expect(verifyToken("offer", token)).toBeNull();
  });
});

describe("what a client may do", () => {
  it("is shortlist, reject or ask for an interview, never offer or joined", () => {
    expect([...CLIENT_STAGES].sort()).toEqual(["INTERVIEW_SCHEDULED", "REJECTED", "SHORTLISTED"]);
  });
});
