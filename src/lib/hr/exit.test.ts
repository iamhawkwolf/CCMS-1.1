import { describe, expect, it } from "vitest";
import { attrition, defaultLastWorkingDay, exitStage, headcountOn, monthlyMovement, noticeServed, parseExit, parseInterview, reasonCounts } from "./exit";
import { GRATUITY_CAP, computeFnf, gratuity, noticeShortfall, parseFnfForm, readInputs, type FnfInputs } from "./fnf";

const d = (s: string): Date => new Date(`${s}T00:00:00.000Z`);

describe("gratuity", () => {
  const base = { monthlyBasic: 30000, applies: true, deathOrDisability: false, count240: false };
  it("is 15 days' basic per year over 26, with a part year over six months counted whole", () => {
    // 2019-01-01 to 2025-02-15: 6 years 1 month 15 days -> 6 years
    const g = gratuity({ ...base, joinedOn: d("2019-01-01"), lastWorkingOn: d("2025-02-15") });
    expect(g.eligible).toBe(true);
    expect(g.yearsCounted).toBe(6);
    expect(g.amount).toBe(103846); // 30000 x 15 x 6 / 26 = 103846.15
    expect(gratuity({ ...base, joinedOn: d("2020-03-01"), lastWorkingOn: d("2025-09-30") }).yearsCounted).toBe(6); // 5 years 7 months
    expect(gratuity({ ...base, joinedOn: d("2020-01-01"), lastWorkingOn: d("2025-06-30") }).yearsCounted).toBe(5); // 5 years 6 months exactly
    expect(gratuity({ ...base, joinedOn: d("2020-01-01"), lastWorkingOn: d("2025-07-01") }).yearsCounted).toBe(6); // 5 years 6 months 1 day
  });
  it("needs five years, unless death or disablement, or the 4 years 240 days reading is chosen", () => {
    const short = { ...base, joinedOn: d("2022-01-01"), lastWorkingOn: d("2026-09-30") }; // 4 years 9 months
    expect(gratuity(short)).toMatchObject({ eligible: false, amount: 0 });
    expect(gratuity(short).reason).toContain("five years");
    expect(gratuity({ ...short, count240: true }).eligible).toBe(true);
    expect(gratuity({ ...short, joinedOn: d("2022-06-01"), count240: true }).eligible).toBe(false); // 4 years 4 months
    expect(gratuity({ ...short, deathOrDisability: true }).eligible).toBe(true);
  });
  it("respects the cap, the covered switch and bad dates", () => {
    const g = gratuity({ monthlyBasic: 200000, applies: true, deathOrDisability: false, count240: false, joinedOn: d("1996-01-01"), lastWorkingOn: d("2026-01-31") });
    expect(g.capped).toBe(true);
    expect(g.amount).toBe(GRATUITY_CAP);
    expect(gratuity({ ...base, applies: false, joinedOn: d("2010-01-01"), lastWorkingOn: d("2026-01-31") }).eligible).toBe(false);
    expect(gratuity({ ...base, joinedOn: null, lastWorkingOn: d("2026-01-31") }).eligible).toBe(false);
    expect(gratuity({ ...base, joinedOn: d("2027-01-01"), lastWorkingOn: d("2026-01-31") }).eligible).toBe(false);
  });
});

describe("full and final worksheet", () => {
  const inputs: FnfInputs = {
    exitKind: "RESIGNATION", joinedOn: "2019-04-01", lastWorkingOn: "2026-12-31", monthlyGross: 80000, monthlyBasic: 40000, monthDays: 30, encashBasisDays: 26,
    unpaidSalaryDays: 10, encashDays: 12, noticeRequiredDays: 60, noticeServedDays: 45, noticeWaivedDays: 0, noticePayInLieuDays: 0,
    bonus: 0, otherEarnings: 0, reimbursements: 0, advanceRecovery: 5000, assetRecovery: 0, otherDeductions: 0, tds: 10000, gratuityApplies: true, deathOrDisability: false, count240: false,
  };
  it("matches a hand calculation", () => {
    // Service 7 years 9 months -> 8 years. Gratuity 40000 x 15 x 8 / 26 = 184,615.38. Salary 80000/30 x 10 = 26,666.67.
    // Encashment 40000/26 x 12 = 18,461.54. Notice short by 15 days: 80000/30 x 15 = 40,000.
    const r = computeFnf(inputs);
    const by = Object.fromEntries(r.lines.map((l) => [l.key, l.amount]));
    expect(by).toMatchObject({ salary: 26667, encash: 18462, gratuity: 184615, shortfall: 40000, advance: 5000, tds: 10000 });
    expect(r.earnings).toBe(229744);
    expect(r.deductions).toBe(55000);
    expect(r.net).toBe(174744);
    expect(r.shortfallDays).toBe(15);
  });
  it("charges a notice shortfall only on a resignation, and lets the company waive days", () => {
    expect(computeFnf({ ...inputs, exitKind: "TERMINATION" }).lines.find((l) => l.key === "shortfall")).toBeUndefined();
    expect(computeFnf({ ...inputs, noticeWaivedDays: 15 }).shortfallDays).toBe(0);
    expect(computeFnf({ ...inputs, noticeServedDays: 70 }).shortfallDays).toBe(0);
    expect(noticeShortfall(60, 45, 10)).toBe(5);
  });
  it("shows a gratuity line saying why when it is not payable, and a negative net when the person owes money", () => {
    const r = computeFnf({ ...inputs, joinedOn: "2024-01-01", unpaidSalaryDays: 0, encashDays: 0, advanceRecovery: 90000 });
    expect(r.lines.find((l) => l.key === "gratuity")?.how).toContain("Not payable");
    expect(r.net).toBeLessThan(0);
  });
  it("pays notice pay for a termination without notice", () => {
    const r = computeFnf({ ...inputs, exitKind: "TERMINATION", noticePayInLieuDays: 30, unpaidSalaryDays: 0, encashDays: 0, advanceRecovery: 0, tds: 0, joinedOn: "2025-01-01" });
    expect(r.lines.find((l) => l.key === "noticepay")?.amount).toBe(80000);
  });
});

describe("reading the worksheet form", () => {
  const base = { exitKind: "RESIGNATION" as const, joinedOn: "2020-01-01", lastWorkingOn: "2026-12-31" };
  it("reads numbers with commas and ticks", () => {
    const p = parseFnfForm({ monthlyGross: "80,000", monthlyBasic: "₹40,000", unpaidSalaryDays: "10.5", gratuityApplies: "on", monthDays: "30", encashBasisDays: "26" }, base);
    expect(p.ok && p.inputs).toMatchObject({ monthlyGross: 80000, monthlyBasic: 40000, unpaidSalaryDays: 10.5, gratuityApplies: true, deathOrDisability: false });
  });
  it("refuses nonsense", () => {
    expect(parseFnfForm({ monthlyGross: "abc" }, base).ok).toBe(false);
    expect(parseFnfForm({ monthlyGross: "-5" }, base).ok).toBe(false);
    expect(parseFnfForm({ monthlyGross: "1000", monthlyBasic: "5000" }, base).ok).toBe(false);
    expect(parseFnfForm({ monthDays: "28" }, base).ok).toBe(false);
  });
  it("reads stored inputs back safely", () => {
    expect(readInputs(null)).toBeNull();
    expect(readInputs({ monthlyGross: 5, exitKind: "TERMINATION", bogus: 1 })).toMatchObject({ monthlyGross: 5, exitKind: "TERMINATION", monthDays: 30, encashBasisDays: 26 });
  });
});

describe("logging an exit", () => {
  const today = d("2026-12-02");
  it("works out the last day from the notice period when none is given", () => {
    const p = parseExit({ kind: "RESIGNATION", noticeGivenOn: "2026-11-02", reason: "Better offer elsewhere" }, 60, today);
    expect(p.ok && p.data.lastWorkingOn).toEqual(d("2027-01-01"));
    expect(defaultLastWorkingDay(d("2026-11-02"), 60)).toEqual(d("2027-01-01"));
    expect(noticeServed(d("2026-11-02"), d("2026-12-31"))).toBe(59);
  });
  it("refuses a missing reason, a last day before the notice, and odd numbers", () => {
    expect(parseExit({ kind: "RESIGNATION", noticeGivenOn: "2026-11-02", reason: "" }, 30, today).ok).toBe(false);
    expect(parseExit({ kind: "RESIGNATION", noticeGivenOn: "2026-11-02", lastWorkingOn: "2026-10-01", reason: "Moving" }, 30, today).ok).toBe(false);
    expect(parseExit({ kind: "RESIGNATION", noticeGivenOn: "2026-11-02", noticeDays: "-1", reason: "Moving" }, 30, today).ok).toBe(false);
    expect(parseExit({ kind: "QUIT", noticeGivenOn: "2026-11-02", reason: "Moving" }, 30, today).ok).toBe(false);
    expect(parseExit({ kind: "RESIGNATION", noticeGivenOn: "2024-01-02", reason: "Moving" }, 30, today).ok).toBe(false);
  });
  it("describes where the exit stands", () => {
    expect(exitStage(d("2026-12-05"), today)).toMatchObject({ label: "3 days to go", tone: "blue" });
    expect(exitStage(d("2026-12-02"), today).label).toBe("Last day today");
    expect(exitStage(d("2026-11-30"), today).label).toBe("Last day was 2 days ago");
  });
  it("reads the exit interview", () => {
    expect(parseInterview({ managerRating: "4", recommend: "yes", liked: "The team" })).toMatchObject({ ok: true, data: { managerRating: "4" } });
    expect(parseInterview({ managerRating: "9" }).ok).toBe(false);
    expect(parseInterview({ recommend: "sure" }).ok).toBe(false);
    expect(parseInterview({}).ok).toBe(false);
  });
});

describe("attrition", () => {
  const people = [
    { joinedOn: d("2020-01-01"), exitedOn: null },
    { joinedOn: d("2021-01-01"), exitedOn: d("2026-03-31"), reason: "Better opportunity" },
    { joinedOn: d("2022-01-01"), exitedOn: d("2026-09-15"), reason: "Performance" },
    { joinedOn: d("2026-02-01"), exitedOn: null },
    { joinedOn: null, exitedOn: null },
  ];
  it("counts headcount on a date", () => {
    expect(headcountOn(people, d("2026-01-01"))).toBe(4); // the joiner of Feb 2026 is not there yet
    expect(headcountOn(people, d("2026-12-31"))).toBe(3);
  });
  it("gives exits against average headcount", () => {
    const a = attrition(people, d("2026-01-01"), d("2026-12-31"));
    expect(a).toMatchObject({ opening: 4, closing: 3, exits: 2, voluntary: 1, involuntary: 1 });
    expect(a.average).toBe(3.5);
    expect(a.ratePercent).toBe(57.1);
    expect(attrition([], d("2026-01-01"), d("2026-12-31")).ratePercent).toBeNull();
  });
  it("lists the last months and the reasons", () => {
    const m = monthlyMovement(people, d("2026-12-02"), 12);
    expect(m).toHaveLength(12);
    expect(m.find((x) => x.month === "2026-03")).toMatchObject({ left: 1, joined: 0 });
    expect(m.find((x) => x.month === "2026-02")).toMatchObject({ joined: 1 });
    expect(reasonCounts(people)).toEqual([{ reason: "Better opportunity", count: 1 }, { reason: "Performance", count: 1 }]);
  });
});
