import { describe, expect, it } from "vitest";
import { isBot, lakhsToRupees, mergeIntoExtracted, parseApplication } from "./apply";

const good = { name: "Priya Nair", phone: "+91 98765 43210", email: "priya@example.com", currentCompany: "Zen Corp", noticeDays: "30", expectedCtc: "12.5", consent: "yes" };

describe("parseApplication", () => {
  it("accepts a complete form and converts lakhs to rupees", () => {
    const r = parseApplication(good);
    expect(r).toEqual({ ok: true, value: { name: "Priya Nair", phone: "+91 98765 43210", email: "priya@example.com", currentCompany: "Zen Corp", noticeDays: 30, expectedCtc: 1_250_000 } });
  });
  it("allows blank company, notice and pay", () => {
    const r = parseApplication({ ...good, currentCompany: "", noticeDays: "", expectedCtc: "" });
    expect(r).toEqual({ ok: true, value: expect.objectContaining({ currentCompany: null, noticeDays: null, expectedCtc: null }) });
  });
  it("refuses without the consent tick, whatever else is right", () => {
    for (const consent of [undefined, "", "no", "on", "YES"]) {
      const r = parseApplication({ ...good, consent });
      expect(r.ok).toBe(false);
    }
  });
  it("needs a real name, a 10-digit phone and a valid email", () => {
    expect(parseApplication({ ...good, name: "P" }).ok).toBe(false);
    expect(parseApplication({ ...good, name: "x".repeat(121) }).ok).toBe(false);
    expect(parseApplication({ ...good, phone: "12345" }).ok).toBe(false);
    expect(parseApplication({ ...good, phone: "" }).ok).toBe(false);
    expect(parseApplication({ ...good, email: "priya@" }).ok).toBe(false);
    expect(parseApplication({ ...good, email: "" }).ok).toBe(false);
  });
  it("refuses a notice period that is not a whole number of days from 0 to 365", () => {
    for (const n of ["-1", "366", "2.5", "soon"]) expect(parseApplication({ ...good, noticeDays: n }).ok).toBe(false);
    expect(parseApplication({ ...good, noticeDays: "0" }).ok).toBe(true);
  });
  it("strips control characters and trims", () => {
    const r = parseApplication({ ...good, name: "  Priya\u0000 Nair  ", currentCompany: "  Zen\u0007 Corp " });
    expect(r.ok && r.value.name).toBe("Priya Nair");
    expect(r.ok && r.value.currentCompany).toBe("Zen Corp");
  });
  it("ignores values that are files or missing", () => {
    expect(parseApplication({ ...good, name: new File(["x"], "x.txt") }).ok).toBe(false);
  });
});

describe("lakhsToRupees", () => {
  it("converts, allows commas, and refuses rupees typed in full", () => {
    expect(lakhsToRupees("8")).toEqual({ ok: true, value: 800_000 });
    expect(lakhsToRupees("0.5")).toEqual({ ok: true, value: 50_000 });
    expect(lakhsToRupees("1,000")).toEqual({ ok: true, value: 100_000_000 });
    expect(lakhsToRupees("1200000").ok).toBe(false);
    expect(lakhsToRupees("12.555").ok).toBe(false);
    expect(lakhsToRupees("-3").ok).toBe(false);
    expect(lakhsToRupees("")).toEqual({ ok: true, value: null });
  });
});

describe("honeypot", () => {
  it("flags a filled hidden field only", () => {
    expect(isBot({ website: "http://spam.example" })).toBe(true);
    expect(isBot({ website: "  " })).toBe(false);
    expect(isBot({})).toBe(false);
  });
});

describe("mergeIntoExtracted", () => {
  it("lets what the candidate typed win over what the reader guessed, and keeps the rest", () => {
    const m = mergeIntoExtracted({ name: "P NAIR", phone: null, skills: ["Tally"], experienceYears: 6 }, { name: "Priya Nair", phone: "9876543210", email: "p@x.com", currentCompany: null, noticeDays: 30, expectedCtc: null });
    expect(m).toEqual({ name: "Priya Nair", phone: "9876543210", email: "p@x.com", skills: ["Tally"], experienceYears: 6, noticeDays: 30 });
  });
});
