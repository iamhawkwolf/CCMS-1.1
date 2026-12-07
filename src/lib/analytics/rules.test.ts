import { describe, expect, it } from "vitest";
import {
  average, daysToFill, fillSummary, funnelOf, furthestStep, hrNumbers, leaveByMonth, leaveByType, leaveByWeekday, median, moneyByClient, monthsIn, performanceBy, profitability, reqAgeing, resolveRange,
} from "./rules";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const now = new Date("2026-12-07T06:00:00Z");

describe("resolveRange", () => {
  it("covers the last 30 days including today", () => {
    const r = resolveRange("30d", null, null, now);
    expect(r.from).toEqual(d("2026-11-08"));
    expect(r.to).toEqual(d("2026-12-08"));
  });
  it("starts the financial year on 1 April", () => {
    expect(resolveRange("fy", null, null, now).from).toEqual(d("2026-04-01"));
    expect(resolveRange("fy", null, null, new Date("2027-02-10T06:00:00Z")).from).toEqual(d("2026-04-01"));
  });
  it("takes a custom range, end day included", () => {
    const r = resolveRange("custom", "2026-10-01", "2026-10-31", now);
    expect(r.from).toEqual(d("2026-10-01"));
    expect(r.to).toEqual(d("2026-11-01"));
  });
  it("falls back to 90 days for a bad or backwards range", () => {
    expect(resolveRange("custom", "nope", "2026-10-31", now).key).toBe("90d");
    expect(resolveRange("custom", "2026-10-31", "2026-10-01", now).key).toBe("90d");
    expect(resolveRange("zzz", null, null, now).key).toBe("90d");
  });
  it("lists the months a range touches", () => {
    expect(monthsIn(resolveRange("custom", "2026-10-15", "2026-12-02", now))).toEqual(["2026-10", "2026-11", "2026-12"]);
  });
});

describe("funnel", () => {
  it("counts a profile at every step up to the furthest it reached, and the numbers only fall", () => {
    const f = funnelOf([
      { stage: "SUBMITTED", history: ["SUBMITTED"] },
      { stage: "REJECTED", history: ["SUBMITTED", "SHORTLISTED", "REJECTED"] },
      { stage: "INTERVIEW_SCHEDULED", history: ["SUBMITTED", "SHORTLISTED", "INTERVIEW_SCHEDULED"] },
      { stage: "JOINED", history: ["SUBMITTED", "SHORTLISTED", "INTERVIEW_SCHEDULED", "OFFERED", "JOINED"] },
    ]);
    expect(f.rows.map((r) => r.count)).toEqual([4, 3, 2, 1, 1]);
    expect(f.rejected).toBe(1);
    expect(f.rows[1]!.stepPct).toBe(75);
    expect(f.rows[4]!.overallPct).toBe(25);
  });
  it("treats a client's straight request for an interview as reaching that step", () => {
    expect(furthestStep("INTERVIEW_SCHEDULED", [])).toBe(2);
    expect(furthestStep("REJECTED", [])).toBe(0);
  });
  it("is empty without profiles", () => {
    const f = funnelOf([]);
    expect(f.rows.every((r) => r.count === 0 && r.overallPct === null)).toBe(true);
  });
});

describe("time to fill", () => {
  it("counts whole days and summarises", () => {
    expect(daysToFill(d("2026-11-01"), d("2026-11-21"))).toBe(20);
    const s = fillSummary([
      { id: "a", title: "A", createdAt: d("2026-11-01"), firstJoinedAt: d("2026-11-11") },
      { id: "b", title: "B", createdAt: d("2026-11-01"), firstJoinedAt: d("2026-12-01") },
      { id: "c", title: "C", createdAt: d("2026-11-01"), firstJoinedAt: null },
    ]);
    expect(s).toMatchObject({ filled: 2, average: 20, median: 20, fastest: 10, slowest: 30 });
  });
  it("has no numbers when nothing was filled", () => {
    expect(fillSummary([]).average).toBeNull();
    expect(median([])).toBeNull();
    expect(average([])).toBeNull();
  });
  it("puts open requisitions into age buckets", () => {
    const a = reqAgeing([d("2026-12-01"), d("2026-11-15"), d("2026-10-20"), d("2026-08-01")], d("2026-12-07"));
    expect(a).toEqual({ D0_15: 1, D16_30: 1, D31_60: 1, D60_PLUS: 1 });
  });
});

describe("performance", () => {
  it("groups by person and counts cumulatively", () => {
    const rows = performanceBy([
      { key: "u1", label: "Meera", stage: "JOINED", history: ["JOINED"] },
      { key: "u1", label: "Meera", stage: "SUBMITTED", history: [] },
      { key: "u2", label: "Ravi", stage: "OFFERED", history: [] },
    ]);
    expect(rows[0]).toMatchObject({ key: "u1", submitted: 2, interviewed: 1, offered: 1, placed: 1, placedPct: 50 });
    expect(rows[1]).toMatchObject({ key: "u2", placed: 0, offered: 1 });
  });
});

describe("money", () => {
  const clients = [{ id: "c1", name: "Acme" }, { id: "c2", name: "Zed" }];
  const invoices = [
    { clientId: "c1", status: "SENT", issueDate: d("2026-11-10"), dueDate: d("2026-11-25"), subtotalPaise: 100_000, balancePaise: 118_000 },
    { clientId: "c1", status: "PAID", issueDate: d("2026-10-01"), dueDate: d("2026-10-15"), subtotalPaise: 50_000, balancePaise: 0 },
    { clientId: "c1", status: "DRAFT", issueDate: d("2026-11-12"), dueDate: d("2026-11-30"), subtotalPaise: 999, balancePaise: 999 },
    { clientId: "c2", status: "SENT", issueDate: d("2026-11-20"), dueDate: d("2026-12-30"), subtotalPaise: 20_000, balancePaise: 23_600 },
  ];
  const range = { from: d("2026-11-01"), to: d("2026-12-01") };
  it("adds invoiced, collected, outstanding and overdue per client, leaving out drafts", () => {
    const rows = moneyByClient(clients, invoices, [{ clientId: "c1", amountPaise: 30_000, paidAt: d("2026-11-15") }, { clientId: "c1", amountPaise: 5, paidAt: d("2026-09-01") }], range, d("2026-12-07"));
    const acme = rows.find((r) => r.clientId === "c1")!;
    expect(acme).toMatchObject({ invoicedPaise: 100_000, collectedPaise: 30_000, outstandingPaise: 118_000, overduePaise: 118_000, overdueCount: 1 });
    expect(rows.find((r) => r.clientId === "c2")).toMatchObject({ overduePaise: 0, outstandingPaise: 23_600 });
  });
  it("works out revenue per tracked hour and skips a client with no time", () => {
    const p = profitability([{ id: "c1", name: "Acme", timeBudgetMinutes: 600 }, { id: "c2", name: "Zed", timeBudgetMinutes: null }], new Map([["c1", 120_000]]), new Map([["c1", { minutes: 120, billable: 90 }]]));
    expect(p[0]).toMatchObject({ client: "Acme", perHourPaise: 60_000, billableMinutes: 90 });
    expect(p[1]!.perHourPaise).toBeNull();
  });
});

describe("HR numbers", () => {
  const emps = [
    { joinedOn: d("2025-01-01"), exitedOn: null },
    { joinedOn: d("2025-01-01"), exitedOn: d("2026-11-10") },
    { joinedOn: d("2026-11-05"), exitedOn: null },
    { joinedOn: null, exitedOn: null },
  ];
  it("counts joiners, leavers and attrition against average headcount", () => {
    const h = hrNumbers(emps, { from: d("2026-11-01"), to: d("2026-12-01") });
    expect(h).toMatchObject({ headcountStart: 3, headcountNow: 3, joiners: 1, leavers: 1 });
    expect(h.attritionPct).toBe(33.3);
  });
  it("has no attrition rate with nobody on the books", () => {
    expect(hrNumbers([], { from: d("2026-11-01"), to: d("2026-12-01") }).attritionPct).toBeNull();
  });
  it("sums leave by type, month and weekday", () => {
    const reqs = [{ type: "Casual", from: d("2026-11-02"), days: 1 }, { type: "Casual", from: d("2026-11-06"), days: 0.5 }, { type: "Sick", from: d("2026-12-01"), days: 2 }];
    expect(leaveByType(reqs).map((r) => [r.label, r.days])).toEqual([["Sick", 2], ["Casual", 1.5]]);
    expect(leaveByMonth(reqs, ["2026-11", "2026-12"])).toEqual([1.5, 2]);
    expect(leaveByWeekday(reqs)).toEqual([1, 1, 0, 0, 1, 0, 0]);
  });
});
