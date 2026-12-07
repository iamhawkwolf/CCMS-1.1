import { describe, expect, it } from "vitest";
import { DEFAULT_FIELDS, PUBLIC_JOB_KEYS, buildPublicJob, expiryFromDays, linkState, linkUrl, parseFieldChoice, publicText, redactClient, shouldCountView, storedFields, type JobSource } from "./rules";
import { hashToken, newToken } from "@/lib/team/invites";

const NOW = new Date("2026-12-07T10:00:00Z");
const src: JobSource = {
  title: "Accounts Manager, Acme Textiles",
  location: "Pune",
  experienceMin: 4,
  experienceMax: 8,
  skills: ["Tally", "GST"],
  openings: 2,
  description: "Acme Textiles Pvt Ltd needs a manager. Call 98765 43210 or mail hr@acmetextiles.com. Apply at https://acmetextiles.com/careers today.",
  clientName: "Acme Textiles Pvt Ltd",
};

describe("link state", () => {
  it("is live with no expiry, expired at the date, off once turned off", () => {
    expect(linkState({ revokedAt: null, expiresAt: null }, NOW)).toBe("live");
    expect(linkState({ revokedAt: null, expiresAt: new Date(NOW.getTime() + 1000) }, NOW)).toBe("live");
    expect(linkState({ revokedAt: null, expiresAt: NOW }, NOW)).toBe("expired");
    expect(linkState({ revokedAt: NOW, expiresAt: null }, NOW)).toBe("off");
  });
  it("keeps a turned-off link off even when its date has also passed", () => {
    expect(linkState({ revokedAt: NOW, expiresAt: new Date(NOW.getTime() - 1000) }, NOW)).toBe("off");
  });
});

describe("expiry", () => {
  it("is null for blank, zero, negative and nonsense", () => {
    for (const v of ["", "  ", "0", 0, -3, "abc", undefined, null, NaN]) expect(expiryFromDays(v, NOW)).toBeNull();
  });
  it("counts whole days and caps at 180", () => {
    expect(expiryFromDays("7", NOW)!.toISOString()).toBe("2026-12-14T10:00:00.000Z");
    expect(expiryFromDays(2.9, NOW)!.toISOString()).toBe("2026-12-09T10:00:00.000Z");
    expect(expiryFromDays(9999, NOW)!.getTime() - NOW.getTime()).toBe(180 * 86_400_000);
  });
});

describe("token", () => {
  it("is long, url-safe and hashed to something that is not the token", () => {
    const t = newToken();
    expect(t).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(newToken()).not.toBe(t);
    expect(hashToken(t)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(t)).not.toContain(t);
  });
  it("builds the public address without a double slash", () => {
    expect(linkUrl("https://app.example.com/", "abc")).toBe("https://app.example.com/j/abc");
  });
});

describe("field choice", () => {
  it("always includes the role, drops unknown values and keeps the usual order", () => {
    expect(parseFieldChoice(["skills", "bogus", 7, "location", "skills"])).toEqual(["role", "location", "skills"]);
    expect(parseFieldChoice([])).toEqual(["role"]);
    expect(storedFields(["description", "role"])).toEqual(["role", "description"]);
  });
  it("does not include the description by default", () => {
    expect(DEFAULT_FIELDS).not.toContain("description");
  });
});

describe("the public job", () => {
  it("shows only what was chosen", () => {
    const j = buildPublicJob(src, ["role", "location"], false);
    expect(j.facts).toEqual([{ label: "Location", value: "Pune" }]);
    expect(j.skills).toEqual([]);
    expect(j.description).toBeNull();
  });
  it("shows experience, openings and skills when chosen", () => {
    const j = buildPublicJob(src, ["role", "experience", "openings", "skills"], false);
    expect(j.facts).toEqual([{ label: "Experience", value: "4 to 8 years" }, { label: "Openings", value: "2" }]);
    expect(j.skills).toEqual(["Tally", "GST"]);
  });
  it("hides the client's name, in the title and the description, unless the consultant ticked to show it", () => {
    const hidden = buildPublicJob(src, ["role", "description"], false);
    expect(hidden.client).toBeNull();
    expect(JSON.stringify(hidden)).not.toMatch(/acme|textiles/i);
    const shown = buildPublicJob(src, ["role", "description"], true);
    expect(shown.client).toBe("Acme Textiles Pvt Ltd");
    expect(shown.title).toContain("Acme Textiles");
  });
  it("never shows a phone number, an email address or a web link, even when the client is shown", () => {
    const j = buildPublicJob(src, ["role", "description"], true);
    expect(j.description).not.toContain("98765 43210");
    expect(j.description).not.toContain("hr@acmetextiles.com");
    expect(j.description).not.toMatch(/https?:\/\//);
    expect(j.description).toContain("[link hidden]");
  });
  it("has exactly the pinned keys", () => {
    expect(Object.keys(buildPublicJob(src, DEFAULT_FIELDS, false))).toEqual([...PUBLIC_JOB_KEYS]);
  });
  it("shows an open-ended experience range plainly", () => {
    expect(buildPublicJob({ ...src, experienceMin: 5, experienceMax: null }, ["experience"], false).facts[0]!.value).toBe("5+ years");
    expect(buildPublicJob({ ...src, experienceMin: null, experienceMax: 3 }, ["experience"], false).facts[0]!.value).toBe("Up to 3 years");
    expect(buildPublicJob({ ...src, experienceMin: 1, experienceMax: 1 }, ["experience"], false).facts[0]!.value).toBe("1 year");
  });
});

describe("hiding the client", () => {
  it("hides the whole name and its distinctive words, not short common ones", () => {
    expect(redactClient("Acme Textiles Pvt Ltd is hiring. Acme pays well. Our Ltd of 4 is small.", "Acme Textiles Pvt Ltd")).toBe("our client is hiring. our client pays well. Our Ltd of 4 is small.");
  });
  it("leaves text alone when the name is too short to be safe to search for", () => {
    expect(redactClient("It is an IT job", "IT")).toBe("It is an IT job");
  });
  it("handles regex characters in a name", () => {
    expect(publicText("Join A+B (India) today", { hideClient: true, clientName: "A+B (India)" })).toBe("Join our client today");
  });
});

describe("view counting", () => {
  it("counts a first view and one after the window, not a refresh", () => {
    expect(shouldCountView(null, NOW)).toBe(true);
    expect(shouldCountView(new Date(NOW.getTime() - 60_000), NOW)).toBe(false);
    expect(shouldCountView(new Date(NOW.getTime() - 31 * 60_000), NOW)).toBe(true);
  });
});
