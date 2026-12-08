import { describe, expect, it } from "vitest";
import {
  budgetStatus, budgetWords, canChangeEntry, clientReport, elapsedMinutes, formatHours, formatMinutes, hourlyAmountPaise, istDay, monthRange, parseBudget, parseDuration, parseMonth, timerResult, timesheetGrid,
  validateEdit, weekDays, weekRange, weekStartOf,
} from "./rules";

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

describe("durations", () => {
  it("shows minutes and hours", () => {
    expect(formatMinutes(90)).toBe("1h 30m");
    expect(formatMinutes(45)).toBe("45m");
    expect(formatMinutes(120)).toBe("2h");
    expect(formatMinutes(-5)).toBe("0m");
    expect(formatHours(90)).toBe("1.50");
  });
  it("reads what people type", () => {
    expect(parseDuration("1h 30m")).toBe(90);
    expect(parseDuration("1h30m")).toBe(90);
    expect(parseDuration("90m")).toBe(90);
    expect(parseDuration("2h")).toBe(120);
    expect(parseDuration("1:30")).toBe(90);
    expect(parseDuration("1.5")).toBe(90);
    expect(parseDuration("1.5h")).toBe(90);
    expect(parseDuration("45 min")).toBe(45);
  });
  it("rejects nonsense, zero and more than a day", () => {
    for (const bad of ["", "abc", "0", "0m", "25h", "1:75", "h"]) expect(parseDuration(bad), bad).toBeNull();
  });
  it("counts at least a minute and cuts off a forgotten timer", () => {
    const t = new Date("2026-12-07T10:00:00Z");
    expect(elapsedMinutes(t, t)).toBe(1);
    expect(elapsedMinutes(t, new Date(t.getTime() + 95 * 60000))).toBe(95);
    expect(timerResult(t, new Date(t.getTime() + 60 * 60000))).toEqual({ minutes: 60, capped: false });
    expect(timerResult(t, new Date(t.getTime() + 30 * 3600000))).toEqual({ minutes: 720, capped: true });
  });
});

describe("weeks and months", () => {
  it("finds the Monday", () => {
    expect(weekStartOf(d("2026-12-07")).toISOString().slice(0, 10)).toBe("2026-12-07"); // a Monday
    expect(weekStartOf(d("2026-12-13")).toISOString().slice(0, 10)).toBe("2026-12-07"); // the Sunday after
    expect(weekDays(d("2026-12-07"))).toHaveLength(7);
  });
  it("covers the week in India time", () => {
    const r = weekRange(d("2026-12-07"));
    expect(r.from.toISOString()).toBe("2026-12-06T18:30:00.000Z");
    expect(r.to.toISOString()).toBe("2026-12-13T18:30:00.000Z");
  });
  it("takes a month key", () => {
    expect(parseMonth("2026-12")?.toISOString().slice(0, 10)).toBe("2026-12-01");
    expect(parseMonth("2026-13")).toBeNull();
    expect(parseMonth(undefined)).toBeNull();
    expect(monthRange(d("2026-12-01")).to.toISOString()).toBe("2026-12-31T18:30:00.000Z");
  });
  it("puts a late-night entry on the Indian day", () => {
    expect(istDay(new Date("2026-12-07T20:00:00Z")).toISOString().slice(0, 10)).toBe("2026-12-08");
  });
});

describe("timesheet grid", () => {
  const e = (taskId: string, at: string, minutes: number, billable = true) => ({ taskId, taskTitle: `Task ${taskId}`, clientName: "Acme", startedAt: new Date(at), minutes, billable });
  it("sums by task and day", () => {
    const g = timesheetGrid([e("a", "2026-12-07T05:00:00Z", 60), e("a", "2026-12-07T09:00:00Z", 30), e("a", "2026-12-09T05:00:00Z", 45, false), e("b", "2026-12-08T05:00:00Z", 15), e("z", "2026-12-20T05:00:00Z", 99)], d("2026-12-07"));
    expect(g.rows).toHaveLength(2);
    expect(g.rows[0]!.perDay).toEqual([90, 0, 45, 0, 0, 0, 0]);
    expect(g.dayTotals).toEqual([90, 15, 45, 0, 0, 0, 0]);
    expect(g.total).toBe(150);
    expect(g.billable).toBe(105);
  });
  it("is empty for a quiet week", () => {
    const g = timesheetGrid([], d("2026-12-07"));
    expect(g.total).toBe(0);
    expect(g.rows).toEqual([]);
  });
});

describe("budgets", () => {
  it("has no status without a budget", () => { expect(budgetStatus(100, null)).toBeNull(); expect(budgetStatus(100, 0)).toBeNull(); });
  it("warns near the limit and when over", () => {
    expect(budgetStatus(300, 600)?.level).toBe("ok");
    expect(budgetStatus(480, 600)?.level).toBe("near");
    expect(budgetStatus(600, 600)?.level).toBe("near");
    expect(budgetStatus(601, 600)?.level).toBe("over");
    expect(budgetStatus(480, 600)?.pct).toBe(80);
  });
  it("says it in words", () => {
    expect(budgetWords(budgetStatus(720, 600)!, "Payroll")).toBe("Payroll: 2h over the 10h budget (120%)");
    expect(budgetWords(budgetStatus(500, 600)!, "Acme")).toContain("83% of the 10h budget");
  });
  it("reads a typed budget", () => {
    expect(parseBudget("40h")).toBe(2400);
    expect(parseBudget("")).toBeNull();
    expect(parseBudget("lots")).toBeUndefined();
  });
});

describe("client report", () => {
  it("splits billable, non-billable and unbilled", () => {
    const r = clientReport([
      { clientId: "c1", clientName: "Acme", taskId: "t1", taskTitle: "Payroll", userName: "Meera", minutes: 120, billable: true },
      { clientId: "c1", clientName: "Acme", taskId: "t1", taskTitle: "Payroll", userName: "Karan", minutes: 60, billable: true, invoiceId: "inv1" },
      { clientId: "c1", clientName: "Acme", taskId: "t2", taskTitle: "Training", userName: "Meera", minutes: 30, billable: false },
      { clientId: "c2", clientName: "Zenith", taskId: "t3", taskTitle: "Review", userName: "Meera", minutes: 600, billable: true },
    ]);
    expect(r.map((x) => x.client)).toEqual(["Zenith", "Acme"]);
    const a = r[1]!;
    expect(a).toMatchObject({ total: 210, billable: 180, nonBillable: 30, unbilled: 120 });
    expect(a.tasks[0]).toMatchObject({ title: "Payroll", total: 180 });
    expect(a.people[0]).toEqual({ name: "Meera", minutes: 150 });
  });
  it("prices minutes at an hourly rate", () => { expect(hourlyAmountPaise(90, 80_000)).toBe(120_000); expect(hourlyAmountPaise(1, 100)).toBe(2); });
});

describe("who may change", () => {
  it("lets admins and owners", () => {
    expect(canChangeEntry("ADMIN", "u1", "u2")).toBe(true);
    expect(canChangeEntry("CONSULTANT", "u1", "u1")).toBe(true);
    expect(canChangeEntry("CONSULTANT", "u1", "u2")).toBe(false);
  });
  it("needs a time and a reason", () => {
    expect(validateEdit({ minutes: null, reason: "fix", note: "" })).toMatch(/Enter the time/);
    expect(validateEdit({ minutes: 30, reason: "no", note: "" })).toMatch(/why/);
    expect(validateEdit({ minutes: 30, reason: "Forgot to stop", note: "" })).toBeNull();
  });
});
