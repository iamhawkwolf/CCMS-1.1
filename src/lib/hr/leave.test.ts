import { describe, expect, it } from "vitest";
import { utcDate } from "./dates";
import { balanceProblem, carryPlan, entitlementPlan, fixedHolidays, leaveDays, leaveYearOf, monthUsage, parseHolidayText, parseLeaveType, parseMonth, parseRequest, parseWeekOffs, previousYear, rangesOverlap } from "./leave";

const d = (s: string): Date => new Date(`${s}T00:00:00.000Z`);
const none = new Set<string>();

describe("leave year", () => {
  it("is the calendar year or April to March", () => {
    expect(leaveYearOf(d("2026-11-22"), 1)).toMatchObject({ label: "2026", start: d("2026-01-01"), end: d("2026-12-31") });
    expect(leaveYearOf(d("2027-02-10"), 4)).toMatchObject({ label: "2026-27", start: d("2026-04-01"), end: d("2027-03-31") });
    expect(leaveYearOf(d("2026-04-01"), 4).label).toBe("2026-27");
    expect(previousYear(leaveYearOf(d("2026-05-01"), 4), 4).label).toBe("2025-26");
  });
});

describe("counting days", () => {
  it("skips weekly offs and holidays", () => {
    // Mon 9 Nov to Sun 15 Nov 2026 with Sunday off and Wed 11 Nov a holiday: Mon, Tue, Thu, Fri, Sat = 5
    expect(leaveDays(d("2026-11-09"), d("2026-11-15"), false, [0], new Set(["2026-11-11"]))).toBe(5);
    expect(leaveDays(d("2026-11-09"), d("2026-11-15"), false, [0, 6], new Set(["2026-11-11"]))).toBe(4);
  });
  it("counts a half day only on one working day", () => {
    expect(leaveDays(d("2026-11-09"), d("2026-11-09"), true, [0], none)).toBe(0.5);
    expect(leaveDays(d("2026-11-15"), d("2026-11-15"), true, [0], none)).toBe(0);
    expect(leaveDays(d("2026-11-09"), d("2026-11-10"), true, [0], none)).toBe(0);
  });
  it("reads week offs safely", () => {
    expect(parseWeekOffs("0,6")).toEqual([0, 6]);
    expect(parseWeekOffs("")).toEqual([0]);
    expect(parseWeekOffs("0,9")).toEqual([0]);
    expect(parseWeekOffs("0,1,2,3,4,5,6")).toEqual([0]);
  });
  it("finds overlapping ranges", () => {
    expect(rangesOverlap({ from: d("2026-11-09"), to: d("2026-11-11") }, { from: d("2026-11-11"), to: d("2026-11-12") })).toBe(true);
    expect(rangesOverlap({ from: d("2026-11-09"), to: d("2026-11-10") }, { from: d("2026-11-11"), to: d("2026-11-12") })).toBe(false);
  });
});

describe("leave types", () => {
  it("parses and normalises", () => {
    expect(parseLeaveType({ code: "cl", name: "Casual leave", annualDays: "12", accrual: "UPFRONT" })).toMatchObject({ ok: true, data: { code: "CL", annualDays: 12, accrual: "UPFRONT", paid: true, carryForwardMax: 0, maxBalance: null } });
    expect(parseLeaveType({ code: "LWP", name: "Loss of pay", paid: "off", carryForwardMax: "5", maxBalance: "9" })).toMatchObject({ ok: true, data: { paid: false, carryForwardMax: 0, maxBalance: null } });
  });
  it("refuses bad input", () => {
    expect(parseLeaveType({ code: "", name: "x" }).ok).toBe(false);
    expect(parseLeaveType({ code: "CL", name: "Casual", annualDays: "12.3" }).ok).toBe(false);
    expect(parseLeaveType({ code: "CL", name: "Casual", annualDays: "-1" }).ok).toBe(false);
    expect(parseLeaveType({ code: "CL", name: "Casual", annualDays: "12", maxBalance: "abc" }).ok).toBe(false);
  });
});

describe("entitlements", () => {
  const year = leaveYearOf(d("2026-11-22"), 1);
  const base = { employeeId: "e1", typeId: "t1", year, existing: new Set<string>(), balance: 0 };
  it("grants the full year upfront once", () => {
    const rules = { annualDays: 12, accrual: "UPFRONT" as const, carryForwardMax: 0, maxBalance: null, paid: true };
    const plan = entitlementPlan({ ...base, rules, joinedOn: d("2020-01-01"), today: d("2026-11-22") });
    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({ kind: "GRANT", days: 12, date: d("2026-01-01") });
    expect(entitlementPlan({ ...base, rules, joinedOn: d("2020-01-01"), today: d("2026-11-22"), existing: new Set([plan[0]!.refKey]) })).toEqual([]);
  });
  it("pro-rates a joiner by whole months, joining month included", () => {
    const rules = { annualDays: 12, accrual: "UPFRONT" as const, carryForwardMax: 0, maxBalance: null, paid: true };
    expect(entitlementPlan({ ...base, rules, joinedOn: d("2026-07-20"), today: d("2026-11-22") })[0]!.days).toBe(6); // Jul..Dec = 6 months
    expect(entitlementPlan({ ...base, rules, joinedOn: d("2026-12-01"), today: d("2026-12-02") })[0]!.days).toBe(1);
  });
  it("credits a twelfth each month up to today", () => {
    const rules = { annualDays: 18, accrual: "MONTHLY" as const, carryForwardMax: 30, maxBalance: null, paid: true };
    const plan = entitlementPlan({ ...base, rules, joinedOn: d("2020-01-01"), today: d("2026-03-15") });
    expect(plan.map((p) => p.days)).toEqual([1.5, 1.5, 1.5]);
    expect(plan.map((p) => p.refKey.slice(-7))).toEqual(["2026-01", "2026-02", "2026-03"]);
  });
  it("starts monthly credits from the joining month", () => {
    const rules = { annualDays: 12, accrual: "MONTHLY" as const, carryForwardMax: 0, maxBalance: null, paid: true };
    const plan = entitlementPlan({ ...base, rules, joinedOn: d("2026-02-10"), today: d("2026-04-02") });
    expect(plan.map((p) => p.refKey.slice(-7))).toEqual(["2026-02", "2026-03", "2026-04"]);
  });
  it("stops at the balance cap and records the capped month as zero", () => {
    const rules = { annualDays: 24, accrual: "MONTHLY" as const, carryForwardMax: 0, maxBalance: 5, paid: true };
    const plan = entitlementPlan({ ...base, rules, joinedOn: d("2020-01-01"), today: d("2026-04-02"), balance: 3 });
    expect(plan.map((p) => p.days)).toEqual([2, 0, 0, 0]);
  });
  it("gives nothing for unpaid or zero-day types", () => {
    expect(entitlementPlan({ ...base, rules: { annualDays: 0, accrual: "UPFRONT", carryForwardMax: 0, maxBalance: null, paid: false }, joinedOn: null, today: d("2026-04-02") })).toEqual([]);
  });
});

describe("carry forward", () => {
  const from = leaveYearOf(d("2026-06-01"), 1), to = leaveYearOf(d("2027-01-01"), 1);
  const rules = { annualDays: 15, accrual: "MONTHLY" as const, carryForwardMax: 10, maxBalance: null, paid: true };
  it("carries up to the cap and lapses the rest", () => {
    const plan = carryPlan({ employeeId: "e1", typeId: "t1", rules, closing: 13.5, from, to, existing: new Set() });
    expect(plan.find((p) => p.kind === "CARRY")).toMatchObject({ days: 10, date: d("2027-01-01") });
    expect(plan.find((p) => p.kind === "LAPSE")).toMatchObject({ days: -3.5, date: d("2026-12-31") });
  });
  it("does nothing twice, or with nothing left", () => {
    const first = carryPlan({ employeeId: "e1", typeId: "t1", rules, closing: 4, from, to, existing: new Set() });
    expect(first).toHaveLength(1);
    expect(carryPlan({ employeeId: "e1", typeId: "t1", rules, closing: 4, from, to, existing: new Set(first.map((f) => f.refKey)) })).toEqual([]);
    expect(carryPlan({ employeeId: "e1", typeId: "t1", rules, closing: 0, from, to, existing: new Set() })).toEqual([]);
  });
});

describe("requests", () => {
  const today = d("2026-11-22");
  it("accepts a normal request and defaults the last day", () => {
    expect(parseRequest({ from: "2026-11-25" }, today, 30)).toMatchObject({ ok: true, data: { from: d("2026-11-25"), to: d("2026-11-25"), half: false } });
  });
  it("refuses bad dates, backdating and long spans", () => {
    expect(parseRequest({ from: "" }, today, 30).ok).toBe(false);
    expect(parseRequest({ from: "2026-11-25", to: "2026-11-24" }, today, 30).ok).toBe(false);
    expect(parseRequest({ from: "2026-09-01" }, today, 30).ok).toBe(false);
    expect(parseRequest({ from: "2026-09-01" }, today, 365).ok).toBe(true);
    expect(parseRequest({ from: "2026-11-25", to: "2027-04-25" }, today, 30).ok).toBe(false);
    expect(parseRequest({ from: "2026-11-25", to: "2026-11-26", half: "on" }, today, 30).ok).toBe(false);
  });
  it("explains a balance problem", () => {
    expect(balanceProblem({ name: "Casual", paid: true }, 3, 2)).toContain("only 2 left");
    expect(balanceProblem({ name: "Casual", paid: true }, 2, 2)).toBeNull();
    expect(balanceProblem({ name: "Loss of pay", paid: false }, 40, 0)).toBeNull();
    expect(balanceProblem({ name: "Casual", paid: true }, 0, 5)).toContain("weekly offs");
  });
});

describe("monthly summary", () => {
  it("counts working days inside the month, splitting a request across months", () => {
    const reqs = [
      { employeeId: "a", typeId: "CL", from: d("2026-10-29"), to: d("2026-11-03"), half: false }, // Thu 29 Oct .. Tue 3 Nov
      { employeeId: "a", typeId: "SL", from: d("2026-11-10"), to: d("2026-11-10"), half: true },
      { employeeId: "b", typeId: "CL", from: d("2026-11-16"), to: d("2026-11-18"), half: false },
    ];
    const holidays = new Set(["2026-11-03"]);
    const nov = monthUsage(reqs, d("2026-11-01"), [0], holidays);
    expect(nov.get("a")?.get("CL")).toBe(1); // Sun 1 is off, Mon 2 counts, Tue 3 is a holiday
    expect(nov.get("a")?.get("SL")).toBe(0.5);
    expect(nov.get("b")?.get("CL")).toBe(3);
    const oct = monthUsage(reqs, d("2026-10-01"), [0], holidays);
    expect(oct.get("a")?.get("CL")).toBe(3); // Thu 29, Fri 30, Sat 31
    expect(oct.get("b")).toBeUndefined();
  });
});

describe("holidays", () => {
  it("reads a pasted list and reports bad lines", () => {
    const r = parseHolidayText(["2026-11-08 | Diwali", "# a comment", "15/08/2026, Independence Day", "not a date | x", "2026-11-08 | again", "2026-12-25"].join("\n"));
    expect(r.items.map((i) => [i.date.toISOString().slice(0, 10), i.name])).toEqual([["2026-11-08", "Diwali"], ["2026-08-15", "Independence Day"]]);
    expect(r.errors).toHaveLength(3);
    expect(r.errors[0]).toContain("Line 4");
  });
  it("lists fixed-date holidays by state, and no moving festivals", () => {
    const ka = fixedHolidays(2027, "KA").map((h) => h.name);
    expect(ka).toContain("Republic Day");
    expect(ka).toContain("Karnataka Rajyotsava");
    expect(ka).not.toContain("Diwali");
    expect(fixedHolidays(2027, null).length).toBe(5);
  });
  it("reads a month", () => {
    expect(parseMonth("2026-11")).toEqual(d("2026-11-01"));
    expect(parseMonth("2026-13")).toBeNull();
    expect(parseMonth(undefined)).toBeNull();
  });
});
