import { describe, expect, it } from "vitest";
import { ExternalAiBlocked, assertExternalAiAllowed, checkEraseReason, checkRetention, consentLine, effectiveRules, externalAiAllowed, lastFour, maskLabel, phoneDigits, retentionCutoff } from "./rules";

describe("consent line", () => {
  it("names the consultancy and the purpose in the second person", () => {
    const l = consentLine("Banyan HR", "employment_records");
    expect(l).toContain("Banyan HR");
    expect(l).toContain("keep your employment documents");
    expect(l).not.toContain(" my ");
  });
});

describe("retention", () => {
  it("rejects periods below the minimum or above the maximum", () => {
    expect(checkRetention("rejected_candidates", 3)).toMatch(/at least 6/);
    expect(checkRetention("exited_employees", 12)).toMatch(/at least 36/);
    expect(checkRetention("notifications", 12)).toBeNull();
    expect(checkRetention("notifications", 500)).toMatch(/Twenty/);
    expect(checkRetention("nope", 12)).toMatch(/Unknown/);
    expect(checkRetention("notifications", 6.5)).not.toBeNull();
  });
  it("counts back whole months", () => {
    expect(retentionCutoff(new Date("2026-12-07T00:00:00Z"), 12).toISOString().slice(0, 10)).toBe("2025-12-07");
    expect(retentionCutoff(new Date("2026-03-15T00:00:00Z"), 4).toISOString().slice(0, 10)).toBe("2025-11-15");
  });
  it("uses the defaults when nothing is saved, and the saved rule when there is one", () => {
    const r = effectiveRules([{ recordType: "rejected_candidates", months: 18, enabled: true }]);
    expect(r.find((x) => x.key === "rejected_candidates")).toMatchObject({ months: 18, enabled: true, custom: true });
    expect(r.find((x) => x.key === "exited_employees")).toMatchObject({ months: 96, enabled: false, custom: false });
    expect(r.find((x) => x.key === "notifications")?.enabled).toBe(true);
  });
  it("never deletes people automatically unless the consultancy switched it on", () => {
    const r = effectiveRules([]);
    expect(r.filter((x) => x.enabled).map((x) => x.key).sort()).toEqual(["notifications", "resume_uploads"]);
  });
});

describe("masking and erasing", () => {
  it("keeps only initials", () => {
    expect(maskLabel("Priya Nair")).toBe("P*** N***");
    expect(maskLabel("  ")).toBe("(unnamed)");
    expect(maskLabel("Anil Kumar Sharma Verma")).toBe("A*** K*** S***");
  });
  it("needs a real reason", () => {
    expect(checkEraseReason("no")).not.toBeNull();
    expect(checkEraseReason("Asked in writing on 4 December")).toBeNull();
    expect(checkEraseReason("x".repeat(301))).not.toBeNull();
  });
  it("normalises phones and shows the last four of IDs", () => {
    expect(phoneDigits("+91 98450-12345")).toBe("919845012345");
    expect(lastFour("ABCDE1234F")).toBe("XXXX234F");
    expect(lastFour("12")).toBe("XXXX");
    expect(lastFour(null)).toBeNull();
  });
});

describe("the AI rule (T28.8)", () => {
  it("blocks a client on its own storage and allows the rest", () => {
    expect(externalAiAllowed({ storageMode: "OWN" })).toBe(false);
    expect(externalAiAllowed({ storageMode: "SHARED" })).toBe(true);
    expect(() => assertExternalAiAllowed({ name: "Acme", storageMode: "OWN" })).toThrow(ExternalAiBlocked);
    expect(() => assertExternalAiAllowed({ name: "Acme", storageMode: "SHARED" })).not.toThrow();
  });
  it("fails closed: an unknown mode is treated as blocked", () => {
    expect(externalAiAllowed({ storageMode: "own" })).toBe(false);
    expect(externalAiAllowed({ storageMode: "" })).toBe(false);
  });
});
