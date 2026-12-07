import { describe, expect, it } from "vitest";
import { buildFrequency, chains, changeSummary, describeFrequency, frequencyForm, parseFrequency, parseRates, parseSlots, rateLines, toRule } from "./library";
import { COMPLIANCE_RULES, type ComplianceRule } from "./rules";
import { isPlatformOwner, platformOwnerEmails } from "./platform";

describe("parseFrequency", () => {
  it("accepts each kind and rejects nonsense", () => {
    expect(parseFrequency({ type: "MONTHLY", dayOfNextMonth: 15 })).toEqual({ type: "MONTHLY", dayOfNextMonth: 15 });
    expect(parseFrequency({ type: "MONTHLY", dayOfNextMonth: 0 })).toBeNull();
    expect(parseFrequency({ type: "MONTHLY_END" })).toEqual({ type: "MONTHLY_END" });
    expect(parseFrequency({ type: "YEARLY", month: 2, day: 30 })).toBeNull();
    expect(parseFrequency({ type: "YEARLY", month: 2, day: 29 })).toEqual({ type: "YEARLY", month: 2, day: 29 });
    expect(parseFrequency({ type: "HALF_YEARLY", due: [{ month: 6, day: 30 }] })).toBeNull();
    expect(parseFrequency({ type: "QUARTERLY", due: [{ month: 7, day: 31 }, { month: 10, day: 31 }] })?.type).toBe("QUARTERLY");
    expect(parseFrequency({ type: "WEEKLY" })).toBeNull();
    expect(parseFrequency(null)).toBeNull();
  });
  it("round-trips every starter rule", () => {
    for (const r of COMPLIANCE_RULES) expect(parseFrequency(JSON.parse(JSON.stringify(r.frequency)))).toEqual(r.frequency);
  });
});

describe("parseSlots and buildFrequency", () => {
  it("reads dates written as 30 Sep, 31/3 or 30-sep", () => {
    expect(parseSlots("30 Sep, 31 Mar")).toEqual([{ month: 9, day: 30 }, { month: 3, day: 31 }]);
    expect(parseSlots("31/3; 30-sep")).toEqual([{ month: 3, day: 31 }, { month: 9, day: 30 }]);
  });
  it("rejects dates that do not exist", () => {
    expect(parseSlots("31 Apr")).toBeNull();
    expect(parseSlots("32 Jan")).toBeNull();
    expect(parseSlots("soon")).toBeNull();
    expect(parseSlots("")).toBeNull();
  });
  it("builds each frequency from form values and says what is wrong", () => {
    expect(buildFrequency({ type: "MONTHLY", day: "20" })).toEqual({ ok: true, frequency: { type: "MONTHLY", dayOfNextMonth: 20 } });
    expect(buildFrequency({ type: "MONTHLY", day: "40" }).ok).toBe(false);
    expect(buildFrequency({ type: "YEARLY", month: "1", day: "31" }).ok).toBe(true);
    expect(buildFrequency({ type: "YEARLY", month: "", day: "" }).ok).toBe(false);
    expect(buildFrequency({ type: "HALF_YEARLY", slots: "30 Jun" })).toEqual({ ok: false, error: "A half-yearly rule has exactly two due dates" });
    expect(buildFrequency({ type: "QUARTERLY", slots: "31 Jul, 31 Oct, 31 Jan, 31 May, 1 Jun" }).ok).toBe(false);
    expect(buildFrequency({ type: "NEVER" }).ok).toBe(false);
  });
  it("puts a frequency back into form values", () => {
    expect(frequencyForm({ type: "HALF_YEARLY", due: [{ month: 9, day: 30 }, { month: 3, day: 31 }] })).toEqual({ type: "HALF_YEARLY", day: "", month: "", slots: "30 Sep, 31 Mar" });
    expect(frequencyForm({ type: "YEARLY", month: 1, day: 15 })).toMatchObject({ type: "YEARLY", day: "15", month: "1" });
  });
});

describe("describing rules", () => {
  it("writes plain words", () => {
    expect(describeFrequency({ type: "MONTHLY", dayOfNextMonth: 15 })).toBe("Every month, by the 15th of the next month");
    expect(describeFrequency({ type: "MONTHLY", dayOfNextMonth: 22 })).toBe("Every month, by the 22nd of the next month");
    expect(describeFrequency({ type: "MONTHLY", dayOfNextMonth: 11 })).toBe("Every month, by the 11th of the next month");
    expect(describeFrequency({ type: "MONTHLY_END" })).toBe("Every month, by the last day of the month");
    expect(describeFrequency({ type: "HALF_YEARLY", due: [{ month: 6, day: 30 }, { month: 12, day: 31 }] })).toBe("Twice a year: 30 Jun and 31 Dec");
  });
  it("summarises a change", () => {
    const before = { title: "PF", frequency: { type: "MONTHLY", dayOfNextMonth: 15 } as const };
    const after = { title: "PF", frequency: { type: "MONTHLY", dayOfNextMonth: 20 } as const, effectiveFrom: new Date("2027-01-01T00:00:00Z") };
    expect(changeSummary(after, before)).toBe("PF: Every month, by the 15th of the next month becomes every month, by the 20th of the next month, from 2027-01-01");
    expect(changeSummary(after)).toBe("PF: Every month, by the 20th of the next month, from 2027-01-01");
  });
});

describe("rates", () => {
  it("reads and writes Label | value lines", () => {
    const rates = parseRates("Employee share | 12% of wages\nA plain line\n\n");
    expect(rates).toEqual([{ label: "Employee share", value: "12% of wages" }, { label: "Rate", value: "A plain line" }]);
    expect(rateLines(rates)).toBe("Employee share | 12% of wages\nRate | A plain line");
  });
});

describe("library rows", () => {
  const row = { id: "r1", kind: "PF", code: "PF", state: "*", title: "PF", frequency: { type: "MONTHLY", dayOfNextMonth: 15 }, effectiveFrom: new Date("2020-01-01T00:00:00Z"), rates: [{ label: "a", value: "b" }], source: null, note: null, verified: true, verifiedOn: null };
  it("turns a row into a rule and drops a broken one", () => {
    expect(toRule(row)).toMatchObject({ id: "r1", kind: "PF", verified: true, rates: [{ label: "a", value: "b" }] });
    expect(toRule({ ...row, frequency: { type: "x" } })).toBeNull();
    expect(toRule({ ...row, kind: "NOPE" })).toBeNull();
  });
  it("groups versions of a rule in order", () => {
    const a: ComplianceRule = { ...toRule(row)!, effectiveFrom: new Date("2027-01-01T00:00:00Z"), id: "r2" };
    const g = chains([a, toRule(row)!, { ...toRule(row)!, id: "k", state: "KA" }]);
    expect(g).toHaveLength(2);
    expect(g.find((x) => x.state === "*")!.versions.map((v) => v.id)).toEqual(["r1", "r2"]);
  });
});

describe("platform owner", () => {
  it("is an admin named in PLATFORM_ADMIN_EMAILS, ignoring case and spacing", () => {
    expect(platformOwnerEmails("A@x.com, b@x.com;c@x.com")).toEqual(["a@x.com", "b@x.com", "c@x.com"]);
    expect(isPlatformOwner({ email: "A@X.com", role: "ADMIN" }, "a@x.com")).toBe(true);
    expect(isPlatformOwner({ email: "a@x.com", role: "CONSULTANT" }, "a@x.com")).toBe(false);
    expect(isPlatformOwner({ email: "z@x.com", role: "ADMIN" }, "a@x.com")).toBe(false);
  });
  it("is nobody when nothing is set", () => {
    expect(isPlatformOwner({ email: "a@x.com", role: "ADMIN" }, "")).toBe(false);
    expect(platformOwnerEmails("")).toEqual([]);
  });
});
