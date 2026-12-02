import { describe, expect, it } from "vitest";
import {
  AGE_BANDS, LOGGABLE_SOURCES, ageDays, availableActions, bandByKey, bandWindow, budgetLabel, changedFields, checkStatusChange, deadlineDays, experienceLabel, isOverdue, parseRequisitionForm, parseSkills, statusAfter,
  type DetailsLike,
} from "./rules";

const form = (o: Record<string, string>) => ({ title: "Senior Accountant", openings: "2", source: "PHONE", ...o });
const parse = (o: Record<string, string> = {}) => parseRequisitionForm(form(o), { allowedSources: LOGGABLE_SOURCES });

describe("status changes", () => {
  it("offers the right buttons for each status", () => {
    expect(availableActions("OPEN")).toEqual(["HOLD", "CANCEL"]);
    expect(availableActions("ON_HOLD")).toEqual(["CANCEL", "REOPEN"]);
    expect(availableActions("CLOSED")).toEqual(["REOPEN"]);
    expect(availableActions("CANCELLED")).toEqual(["REOPEN"]);
  });
  it("maps actions to the status they lead to", () => {
    expect(statusAfter("HOLD")).toBe("ON_HOLD");
    expect(statusAfter("CANCEL")).toBe("CANCELLED");
    expect(statusAfter("REOPEN")).toBe("OPEN");
  });
  it("needs a reason, and trims it", () => {
    expect(checkStatusChange("OPEN", "HOLD", "  ").ok).toBe(false);
    expect(checkStatusChange("OPEN", "HOLD", "ab").ok).toBe(false);
    expect(checkStatusChange("OPEN", "HOLD", null).ok).toBe(false);
    const r = checkStatusChange("OPEN", "HOLD", "  Budget freeze  ");
    expect(r).toEqual({ ok: true, value: { to: "ON_HOLD", reason: "Budget freeze" } });
  });
  it("refuses a change the current status does not allow", () => {
    const r = checkStatusChange("CANCELLED", "HOLD", "just because");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("cancelled");
    expect(checkStatusChange("OPEN", "REOPEN", "already open").ok).toBe(false);
    expect(checkStatusChange("CLOSED", "CANCEL", "too late").ok).toBe(false);
  });
  it("allows reopening a filled requisition (a joiner dropped out)", () => {
    expect(checkStatusChange("CLOSED", "REOPEN", "Candidate did not join")).toEqual({ ok: true, value: { to: "OPEN", reason: "Candidate did not join" } });
  });
  it("caps a very long reason", () => {
    const r = checkStatusChange("OPEN", "CANCEL", "x".repeat(900));
    expect(r.ok && r.value.reason.length).toBe(300);
  });
});

describe("ageing", () => {
  it("counts Indian calendar days, not 24-hour blocks", () => {
    // 23:30 IST on 1 Dec and 00:30 IST on 2 Dec are one hour apart but one calendar day apart.
    const created = new Date("2026-12-01T18:00:00Z"); // 23:30 IST, 1 Dec
    const now = new Date("2026-12-01T19:00:00Z"); // 00:30 IST, 2 Dec
    expect(ageDays(created, null, now)).toBe(1);
    expect(ageDays(created, null, created)).toBe(0);
  });
  it("stops counting when the requisition ended", () => {
    expect(ageDays(new Date("2026-11-01T06:00:00Z"), new Date("2026-11-11T06:00:00Z"), new Date("2026-12-31T06:00:00Z"))).toBe(10);
  });
  it("never goes negative", () => {
    expect(ageDays(new Date("2026-12-05T06:00:00Z"), null, new Date("2026-12-01T06:00:00Z"))).toBe(0);
  });
  it("bands cover every age exactly once", () => {
    const now = new Date("2026-12-10T06:00:00Z");
    for (const age of [0, 1, 14, 15, 29, 30, 59, 60, 400]) {
      const created = new Date(now.getTime() - age * 86_400_000);
      const inBands = AGE_BANDS.filter((b) => {
        const w = bandWindow(b, now);
        return created < w.before && (w.from === null || created >= w.from);
      });
      expect(inBands.map((b) => b.key), `age ${age}`).toHaveLength(1);
      const band = inBands[0]!;
      expect(age >= band.min && (band.max === null || age <= band.max)).toBe(true);
    }
    expect(bandByKey("nope")).toBeUndefined();
  });
  it("overdue means open and past its deadline", () => {
    const now = new Date("2026-12-10T06:00:00Z");
    const yesterday = new Date("2026-12-09T00:00:00Z");
    const today = new Date("2026-12-10T00:00:00Z");
    expect(isOverdue({ status: "OPEN", deadline: yesterday }, now)).toBe(true);
    expect(isOverdue({ status: "OPEN", deadline: today }, now)).toBe(false); // due today is not late yet
    expect(isOverdue({ status: "ON_HOLD", deadline: yesterday }, now)).toBe(false);
    expect(isOverdue({ status: "CLOSED", deadline: yesterday }, now)).toBe(false);
    expect(isOverdue({ status: "OPEN", deadline: null }, now)).toBe(false);
    expect(deadlineDays({ status: "OPEN", deadline: new Date("2026-12-13T00:00:00Z") }, now)).toBe(3);
    expect(deadlineDays({ status: "CANCELLED", deadline: today }, now)).toBeNull();
  });
});

describe("parseSkills", () => {
  it("splits on commas, semicolons and new lines, trims and drops repeats", () => {
    expect(parseSkills("Excel, Tally;  GST\n excel ,, Payroll  processing")).toEqual(["Excel", "Tally", "GST", "Payroll processing"]);
    expect(parseSkills("")).toEqual([]);
  });
  it("bounds the count and length", () => {
    expect(parseSkills(Array.from({ length: 50 }, (_, i) => `s${i}`).join(","))).toHaveLength(30);
    expect(parseSkills("x".repeat(100))[0]).toHaveLength(40);
  });
});

describe("parseRequisitionForm", () => {
  it("accepts the minimum: a role, openings and a source", () => {
    const r = parse();
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value).toMatchObject({ title: "Senior Accountant", openings: 2, source: "PHONE", priority: "NORMAL", skills: [], deadline: null, location: null, budgetMin: null });
  });
  it("reads every detail", () => {
    const r = parse({ location: " Bengaluru ", experienceMin: "3", experienceMax: "6", skills: "Tally, GST", budgetMin: "600000", budgetMax: "900000", noticeMaxDays: "30", deadline: "2026-12-31", priority: "URGENT", notes: "Ravi called at 4pm" });
    expect(r).toEqual({ ok: true, value: { title: "Senior Accountant", department: null, openings: 2, source: "PHONE", location: "Bengaluru", experienceMin: 3, experienceMax: 6, skills: ["Tally", "GST"], budgetMin: 600000, budgetMax: 900000, noticeMaxDays: 30, deadline: "2026-12-31", priority: "URGENT", notes: "Ravi called at 4pm" } });
  });
  it("reads the department, trimmed and bounded, and treats a blank one as none", () => {
    const withDept = parse({ department: "  Finance  " });
    expect(withDept.ok && withDept.value.department).toBe("Finance");
    const blank = parse({ department: "   " });
    expect(blank.ok && blank.value.department).toBeNull();
    const long = parse({ department: "x".repeat(200) });
    expect(long.ok && long.value.department).toHaveLength(80);
  });
  it.each([
    [{ title: "A" }, "role"],
    [{ openings: "0" }, "Openings"],
    [{ openings: "two" }, "Openings"],
    [{ source: "PORTAL" }, "came in"],
    [{ source: "" }, "came in"],
    [{ priority: "SOON" }, "priority"],
    [{ experienceMin: "7", experienceMax: "3" }, "experience"],
    [{ experienceMin: "-1" }, "experience"],
    [{ experienceMin: "2.5" }, "experience"],
    [{ budgetMin: "900000", budgetMax: "600000" }, "Budget"],
    [{ noticeMaxDays: "9999" }, "Notice"],
    [{ deadline: "31/12/2026" }, "deadline"],
    [{ deadline: "2026-02-31" }, "deadline"],
  ])("rejects %j", (o, word) => {
    const r = parse(o);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.toLowerCase()).toContain(word.toLowerCase());
  });
  it("only accepts the sources it was told about", () => {
    expect(parseRequisitionForm(form({ source: "PORTAL" }), { allowedSources: ["PORTAL"] }).ok).toBe(true);
  });
});

describe("labels", () => {
  it("writes experience and budget ranges plainly", () => {
    expect(experienceLabel(null, null)).toBeNull();
    expect(experienceLabel(3, 5)).toBe("3 to 5 years");
    expect(experienceLabel(4, 4)).toBe("4 years");
    expect(experienceLabel(5, null)).toBe("5+ years");
    expect(experienceLabel(null, 4)).toBe("up to 4 years");
    expect(budgetLabel(600000, 900000)).toBe("₹6L to ₹9L a year");
    expect(budgetLabel(450000, null)).toBe("from ₹4.5L a year");
    expect(budgetLabel(null, 50000)).toBe("up to ₹50,000 a year");
    expect(budgetLabel(null, null)).toBeNull();
  });
});

describe("changedFields", () => {
  const base: DetailsLike = { title: "A role", openings: 1, source: "PHONE", location: null, experienceMin: null, experienceMax: null, skills: ["Tally"], budgetMin: null, budgetMax: null, noticeMaxDays: null, deadline: new Date("2026-12-31T00:00:00Z"), priority: "NORMAL", notes: null };
  it("is empty when nothing changed, including a stored date against the typed one", () => {
    expect(changedFields(base, { ...base, deadline: "2026-12-31" })).toEqual([]);
  });
  it("names each thing that changed", () => {
    expect(changedFields(base, { ...base, priority: "HIGH", deadline: "2027-01-15", skills: ["Tally", "GST"], experienceMax: 5 })).toEqual(["experience", "skills", "deadline", "priority"]);
    expect(changedFields(base, { ...base, deadline: null })).toEqual(["deadline"]);
  });
});
