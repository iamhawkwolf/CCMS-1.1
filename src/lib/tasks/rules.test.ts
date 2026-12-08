import { describe, expect, it } from "vitest";
import { anchorDayFor, completionBlockers, expandTemplate, findMentions, linkHref, nextDueDate, parseChecklistLines, parseSubtaskLines, readChecklist, readSubtasks, shouldEscalate, workloadBy } from "./rules";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const iso = (x: Date | null) => x?.toISOString().slice(0, 10);

describe("nextDueDate", () => {
  it("repeats weekly", () => expect(iso(nextDueDate(d("2026-12-07"), "WEEKLY"))).toBe("2026-12-14"));
  it("repeats monthly on the same day", () => expect(iso(nextDueDate(d("2026-12-07"), "MONTHLY"))).toBe("2027-01-07"));
  it("keeps the anchor day through a short month", () => {
    const feb = nextDueDate(d("2027-01-31"), "MONTHLY", 31);
    expect(iso(feb)).toBe("2027-02-28");
    expect(iso(nextDueDate(feb!, "MONTHLY", 31))).toBe("2027-03-31");
  });
  it("handles quarterly, half-yearly and yearly", () => {
    expect(iso(nextDueDate(d("2026-11-15"), "QUARTERLY"))).toBe("2027-02-15");
    expect(iso(nextDueDate(d("2026-11-15"), "HALF_YEARLY"))).toBe("2027-05-15");
    expect(iso(nextDueDate(d("2028-02-29"), "YEARLY", 29))).toBe("2029-02-28");
  });
  it("is null for no or unknown repeat", () => {
    expect(nextDueDate(d("2026-12-07"), null)).toBeNull();
    expect(nextDueDate(d("2026-12-07"), "DAILY")).toBeNull();
  });
  it("anchors month-style repeats only", () => {
    expect(anchorDayFor(d("2026-12-31"), "MONTHLY")).toBe(31);
    expect(anchorDayFor(d("2026-12-31"), "WEEKLY")).toBeNull();
    expect(anchorDayFor(d("2026-12-31"), null)).toBeNull();
  });
});

describe("findMentions", () => {
  const people = [{ id: "m", name: "Meera Iyer" }, { id: "k", name: "Karan Shah" }, { id: "m2", name: "Meera Rao" }, { id: "s", name: "Santhosh R" }];
  it("matches a full name, any case and spacing", () => expect(findMentions("please check @meera  iyer", people)).toEqual(["m"]));
  it("matches a first name only when it is unique", () => {
    expect(findMentions("thanks @Karan", people)).toEqual(["k"]);
    expect(findMentions("thanks @Meera", people)).toEqual([]);
  });
  it("names several people once each", () => expect(findMentions("@Karan Shah and @Santhosh R, also @Karan", people).sort()).toEqual(["k", "s"]));
  it("does not read an email address or half a word as a mention", () => {
    expect(findMentions("write to karan@Karan.example", people)).toEqual([]);
    expect(findMentions("@Karanvir is someone else", people)).toEqual([]);
  });
  it("does not let a full name also count as a first name of another person", () => {
    const ppl = [{ id: "a", name: "Ravi Kumar" }, { id: "b", name: "Ravi" }];
    expect(findMentions("@Ravi Kumar", ppl)).toEqual(["a"]);
  });
  it("copes with names containing regex characters", () => expect(findMentions("@A.B (Ops) hello", [{ id: "x", name: "A.B (Ops)" }])).toEqual(["x"]));
});

describe("completionBlockers", () => {
  it("lets a clean task finish", () => expect(completionBlockers({ openSubtasks: 0, openChecklist: 0 })).toEqual([]));
  it("names what is left", () => {
    expect(completionBlockers({ openSubtasks: 1, openChecklist: 2 })).toEqual(["1 sub-task is not done yet", "2 checklist items are not ticked yet"]);
  });
});

describe("shouldEscalate", () => {
  it("escalates once, a day late", () => {
    expect(shouldEscalate(-1, false, null)).toBe(true);
    expect(shouldEscalate(0, false, null)).toBe(false);
    expect(shouldEscalate(-5, false, new Date())).toBe(false);
    expect(shouldEscalate(-5, true, null)).toBe(false);
  });
});

describe("workloadBy", () => {
  it("counts open work per person and ignores done tasks", () => {
    const today = d("2026-12-07");
    const w = workloadBy([
      { assigneeId: "a", status: "TODO", dueDate: d("2026-12-05") },
      { assigneeId: "a", status: "IN_PROGRESS", dueDate: d("2026-12-10"), budgetMinutes: 90 },
      { assigneeId: "a", status: "DONE", dueDate: d("2026-12-01") },
      { assigneeId: null, status: "TODO", dueDate: d("2027-01-30") },
    ], today);
    expect(w.get("a")).toEqual({ open: 2, inProgress: 1, overdue: 1, dueThisWeek: 1, budgetMinutes: 90 });
    expect(w.get("")).toEqual({ open: 1, inProgress: 0, overdue: 0, dueThisWeek: 0, budgetMinutes: 0 });
  });
});

describe("templates", () => {
  it("reads checklist lines, dropping bullets and blanks", () => {
    expect(parseChecklistLines("- Collect attendance\n\n2) Run payroll\n  * Send payslips  ")).toEqual(["Collect attendance", "Run payroll", "Send payslips"]);
  });
  it("reads sub-tasks with optional days", () => {
    expect(parseSubtaskLines("Collect attendance | 3\nRun payroll\nBad days | x", 1)).toEqual([
      { title: "Collect attendance", dueInDays: 3 }, { title: "Run payroll", dueInDays: 1 }, { title: "Bad days", dueInDays: 1 },
    ]);
  });
  it("reads stored JSON safely", () => {
    expect(readChecklist(["a", 3, "b"])).toEqual(["a", "b"]);
    expect(readChecklist("nope")).toEqual([]);
    expect(readSubtasks([{ title: "x", dueInDays: 2 }, { title: 5 }, null])).toEqual([{ title: "x", dueInDays: 2 }]);
  });
  it("expands a template from the day it is applied", () => {
    const e = expandTemplate({ title: "Payroll run", description: null, dueInDays: 5, recurrence: "MONTHLY", checklist: ["Attendance"], subtasks: [{ title: "Collect", dueInDays: 2 }, { title: "Late one", dueInDays: 30 }] }, d("2026-12-01"));
    expect(iso(e.dueDate)).toBe("2026-12-06");
    expect(e.recurrence).toBe("MONTHLY");
    expect(e.subtasks.map((s) => iso(s.dueDate))).toEqual(["2026-12-03", "2026-12-06"]);
  });
});

describe("linkHref", () => {
  it("builds links for known kinds only", () => {
    expect(linkHref("INVOICE", "abc")).toBe("/app/invoices/abc");
    expect(linkHref("EMPLOYEE", "e1")).toBe("/app/employees/e1");
    expect(linkHref("REQUISITION", "r1")).toBe("/app/requisitions/r1");
    expect(linkHref("OTHER", "x")).toBeNull();
    expect(linkHref("INVOICE", null)).toBeNull();
  });
});

describe("completionBlockers for filings (T20.5)", () => {
  it("asks for the acknowledgement", () => {
    expect(completionBlockers({ openSubtasks: 0, openChecklist: 0, ackMissing: true })).toEqual(["the acknowledgement is not attached (add it under Files as Acknowledgement)"]);
    expect(completionBlockers({ openSubtasks: 0, openChecklist: 0, ackMissing: false })).toEqual([]);
  });
});
