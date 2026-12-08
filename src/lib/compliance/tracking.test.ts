import { describe, expect, it } from "vitest";
import { add, coverage, emptyTally, filedDay, lastMonths, onTimeRate, outcomeOf } from "./tracking";
import { renewalTasks, gratuityDate, gratuityMilestone, registrationState } from "./registrations";
import { COMPLIANCE_RULES, type ComplianceRule } from "./rules";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const today = d("2026-12-10");

describe("outcomeOf", () => {
  const base = { dueDate: d("2026-11-15"), filedOn: null, completedAt: null };
  it("on time when filed on the due date or before", () => {
    expect(outcomeOf({ ...base, status: "DONE", filedOn: d("2026-11-15") }, today)).toEqual({ outcome: "on_time", daysLate: 0 });
    expect(outcomeOf({ ...base, status: "DONE", filedOn: d("2026-11-10") }, today).outcome).toBe("on_time");
  });
  it("late by the days after the due date", () => {
    expect(outcomeOf({ ...base, status: "DONE", filedOn: d("2026-11-18") }, today)).toEqual({ outcome: "late", daysLate: 3 });
  });
  it("uses the day it was ticked off in India when no filing date was given", () => {
    // 23:30 UTC on the 15th is 05:00 IST on the 16th: one day late.
    expect(outcomeOf({ ...base, status: "DONE", completedAt: new Date("2026-11-15T23:30:00Z") }, today)).toEqual({ outcome: "late", daysLate: 1 });
    expect(filedDay({ filedOn: null, completedAt: null })).toBeNull();
  });
  it("overdue when not filed after the due date, open before it", () => {
    expect(outcomeOf({ ...base, status: "TODO" }, today)).toEqual({ outcome: "overdue", daysLate: 25 });
    expect(outcomeOf({ ...base, status: "TODO", dueDate: d("2026-12-10") }, today).outcome).toBe("open");
  });
});

describe("tally and rate", () => {
  it("counts and rounds", () => {
    const t = emptyTally();
    for (const o of ["on_time", "on_time", "late", "overdue", "open"] as const) add(t, o);
    expect(t).toEqual({ onTime: 2, late: 1, overdue: 1, open: 1 });
    expect(onTimeRate(t)).toBe(50);
    expect(onTimeRate(emptyTally())).toBeNull();
  });
  it("lists the last months oldest first", () => {
    expect(lastMonths(d("2026-02-10"), 4)).toEqual(["2025-11", "2025-12", "2026-01", "2026-02"]);
  });
});

describe("coverage", () => {
  const now = d("2026-12-10");
  it("marks Karnataka covered and Delhi's missing Professional Tax as not charged", () => {
    const rows = Object.fromEntries(coverage(COMPLIANCE_RULES, now).map((r) => [r.code, r]));
    expect(rows.KA).toMatchObject({ pt: "covered", lwf: "covered", status: "covered" });
    expect(rows.DL).toMatchObject({ pt: "not_levied", lwf: "missing", status: "partial" });
    expect(rows.BR).toMatchObject({ pt: "missing", status: "none" });
  });
  it("shows a state as checked only when the version in force is checked", () => {
    const ka = COMPLIANCE_RULES.find((r) => r.kind === "PT" && r.state === "KA")!;
    const checked: ComplianceRule[] = [{ ...ka, verified: true }, ...COMPLIANCE_RULES.filter((r) => r !== ka)];
    expect(coverage(checked, now).find((r) => r.code === "KA")!.pt).toBe("checked");
    const newer: ComplianceRule[] = [...checked, { ...ka, id: "n", verified: false, effectiveFrom: d("2027-04-01") }];
    expect(coverage(newer, now).find((r) => r.code === "KA")!.pt).toBe("checked"); // the newer one has not started yet
  });
  it("lists the covered states first", () => {
    const rows = coverage(COMPLIANCE_RULES, now);
    expect(rows[0]!.status).toBe("covered");
    expect(rows[rows.length - 1]!.status).toBe("none");
  });
});

describe("licence renewals", () => {
  it("makes a task 30 days before it runs out, with a stable key", () => {
    const [t] = renewalTasks("c1", [{ id: "r1", kind: "SHOPS_EST", number: "SE/123", expiresOn: d("2027-02-15") }], d("2026-12-10"), d("2027-03-10"));
    expect(t!.dueDate).toEqual(d("2027-01-16"));
    expect(t!.title).toBe("Renew Shops and Establishment registration SE/123 (runs out 15 Feb 2027)");
    expect(t!.sourceKey).toBe("c1:LICENCE:reg-r1-2027-02-15");
    expect(t!.kind).toBe("LICENCE");
  });
  it("waits until it is within the window, and still reminds about one that has just lapsed", () => {
    const far = { id: "r2", kind: "TRADE", number: null, expiresOn: d("2028-01-01") };
    expect(renewalTasks("c1", [far], d("2026-12-10"), d("2027-03-10"))).toHaveLength(0);
    const lapsed = { id: "r3", kind: "FACTORY", number: null, expiresOn: d("2026-12-01") };
    expect(renewalTasks("c1", [lapsed], d("2026-12-10"), d("2027-03-10"))).toHaveLength(1);
    const forgotten = { id: "r4", kind: "FACTORY", number: null, expiresOn: d("2026-08-01") };
    expect(renewalTasks("c1", [forgotten], d("2026-12-10"), d("2027-03-10"))).toHaveLength(0);
  });
  it("says where a licence stands", () => {
    expect(registrationState(d("2026-12-20"), today)).toEqual({ state: "soon", days: 10 });
    expect(registrationState(d("2027-12-20"), today).state).toBe("ok");
    expect(registrationState(d("2026-12-01"), today)).toEqual({ state: "expired", days: -9 });
  });
});

describe("gratuity", () => {
  it("is five years after joining", () => {
    expect(gratuityDate(d("2021-12-10"))).toEqual(d("2026-12-10"));
    expect(gratuityDate(d("2020-02-29"))).toEqual(d("2025-02-28"));
  });
  it("reminds at 60 and 30 days before and on the day, catching up to the nearest milestone", () => {
    expect(gratuityMilestone(75)).toBeNull();
    expect(gratuityMilestone(60)).toBe(60);
    expect(gratuityMilestone(45)).toBe(60);
    expect(gratuityMilestone(30)).toBe(30);
    expect(gratuityMilestone(5)).toBe(30);
    expect(gratuityMilestone(0)).toBe(0);
    expect(gratuityMilestone(-1)).toBeNull();
  });
});
