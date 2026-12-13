import { describe, expect, it } from "vitest";
import { checkConsent, keysOf, parseCandidateForm, parseTags, refreshFromSubmission, type CandidateDetails } from "./fields";

const base: CandidateDetails = { name: "Priya Nair", phone: "98450 12345", email: "priya@mail.example", currentCompany: "Sundaram", location: "Bengaluru", experienceYears: 7, currentCtc: 700000, expectedCtc: 850000, noticeDays: 30, skills: ["Tally", "GST"], tags: [] };

describe("parseCandidateForm", () => {
  it("needs a phone or an email, at least one", () => {
    const none = parseCandidateForm({ name: "A Person" });
    expect(!none.ok && none.error).toMatch(/phone number or an email/);
    expect(parseCandidateForm({ name: "A Person", phone: "  ", email: " " }).ok).toBe(false);
  });
  it("accepts a phone alone or an email alone", () => {
    const p = parseCandidateForm({ name: "A Person", phone: "98450 12345" });
    expect(p.ok && p.value).toMatchObject({ name: "A Person", email: null, skills: [], tags: [], experienceYears: null });
    const e = parseCandidateForm({ name: "A Person", email: "a@b.in" });
    expect(e.ok && e.value).toMatchObject({ phone: null, email: "a@b.in" });
  });
  it("reads every field", () => {
    const r = parseCandidateForm({ name: " Priya ", phone: "+91 98450 12345", email: "p@x.in", currentCompany: "Sundaram", location: "Pune", experienceYears: "5.55", currentCtc: "700000", expectedCtc: "850000", noticeDays: "30", skills: "Tally, tally, GST", tags: "Payroll, Bengaluru Only" });
    expect(r).toEqual({ ok: true, value: { name: "Priya", phone: "+91 98450 12345", email: "p@x.in", currentCompany: "Sundaram", location: "Pune", experienceYears: 5.6, currentCtc: 700000, expectedCtc: 850000, noticeDays: 30, skills: ["Tally", "GST"], tags: ["payroll", "bengaluru-only"] } });
  });
  it.each([
    [{ name: "A" }, "name"],
    [{ name: "Ok Name", phone: "12345" }, "phone"],
    [{ name: "Ok Name", email: "nope" }, "email"],
    [{ name: "Ok Name", experienceYears: "-2" }, "Experience"],
    [{ name: "Ok Name", currentCtc: "12.5" }, "Current CTC"],
    [{ name: "Ok Name", noticeDays: "9999" }, "Notice"],
  ])("rejects %j", (o, word) => {
    const r = parseCandidateForm(o);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain(word);
  });
});

describe("tags and keys", () => {
  it("cleans tags", () => {
    expect(parseTags("  Payroll,, PAYROLL; Ex-Infosys!! ")).toEqual(["payroll", "ex-infosys"]);
    expect(parseTags(Array.from({ length: 40 }, (_, i) => `t${i}`).join(","))).toHaveLength(20);
  });
  it("makes the keys used to recognise a person and search skills", () => {
    expect(keysOf(base)).toEqual({ phoneKey: "9845012345", emailKey: "priya@mail.example", skillKeys: ["tally", "gst"] });
  });
});

describe("refreshFromSubmission", () => {
  it("newer values win, the name stays, skills accumulate", () => {
    const patch = refreshFromSubmission(base, { name: "P. Nair", currentCtc: 760000, currentCompany: "Orchid", skills: ["gst", "Payroll"], location: null });
    expect(patch).toEqual({ currentCtc: 760000, currentCompany: "Orchid", skills: ["Tally", "GST", "Payroll"] });
  });
  it("returns null when nothing is new", () => {
    expect(refreshFromSubmission(base, { currentCtc: 700000, skills: ["TALLY"] })).toBeNull();
    expect(refreshFromSubmission(base, {})).toBeNull();
  });
});

describe("checkConsent", () => {
  const now = new Date("2026-12-10T06:00:00Z");
  it("needs a known method and a real date", () => {
    expect(checkConsent({ method: "EMAIL", date: "2026-12-01", note: " saw reply " }, now)).toEqual({ ok: true, value: { method: "EMAIL", at: new Date("2026-12-01T00:00:00Z"), note: "saw reply" } });
    expect(checkConsent({ method: "TELEPATHY", date: "2026-12-01" }, now).ok).toBe(false);
    expect(checkConsent({ method: "EMAIL", date: "01/12/2026" }, now).ok).toBe(false);
    expect(checkConsent({ method: "EMAIL", date: "2026-02-31" }, now).ok).toBe(false);
  });
  it("refuses a date in the future", () => {
    expect(checkConsent({ method: "VERBAL", date: "2026-12-20" }, now).ok).toBe(false);
    expect(checkConsent({ method: "VERBAL", date: "2026-12-10" }, now).ok).toBe(true);
  });
});
