import { describe, expect, it } from "vitest";
import { parseCsv } from "./csv";
import { addMonthsUtc, nextOccurrence, parseDateInput, upcomingHrDates, utcDate, yearsMonthsBetween } from "./dates";
import { TEMPLATE_CSV, parseEmployee, readEmployeeCsv } from "./employee";
import { ctcChange, currentJob } from "./jobs";

const TODAY = utcDate(2026, 12, 10);

describe("parseCsv", () => {
  it("handles quotes, commas, BOM and Windows line endings", () => {
    const rows = parseCsv('\uFEFFname,note\r\n"Nair, Priya","said ""hi"""\r\n\r\nArjun,\r\n');
    expect(rows).toEqual([["name", "note"], ["Nair, Priya", 'said "hi"'], ["Arjun", ""]]);
  });
  it("reads tab and semicolon separated files", () => {
    expect(parseCsv("a\tb\n1\t2")).toEqual([["a", "b"], ["1", "2"]]);
    expect(parseCsv("a;b\n1;2")).toEqual([["a", "b"], ["1", "2"]]);
  });
});

describe("dates", () => {
  it("reads ISO and Indian dates, rejects impossible ones", () => {
    expect(parseDateInput("2026-12-31")).toEqual(utcDate(2026, 12, 31));
    expect(parseDateInput("31/12/2026")).toEqual(utcDate(2026, 12, 31));
    expect(parseDateInput("31-02-2026")).toBe("invalid");
    expect(parseDateInput("tomorrow")).toBe("invalid");
    expect(parseDateInput("  ")).toBeNull();
  });
  it("adds months without overflowing", () => {
    expect(addMonthsUtc(utcDate(2026, 8, 31), 6)).toEqual(utcDate(2027, 2, 28));
    expect(addMonthsUtc(utcDate(2026, 12, 15), 1)).toEqual(utcDate(2027, 1, 15));
  });
  it("counts completed years and months", () => {
    expect(yearsMonthsBetween(utcDate(2019, 3, 15), utcDate(2026, 12, 10))).toMatchObject({ years: 7, months: 8 });
    expect(yearsMonthsBetween(utcDate(2021, 12, 10), utcDate(2026, 12, 10))).toMatchObject({ years: 5, months: 0, days: 0 });
    expect(yearsMonthsBetween(utcDate(2021, 12, 11), utcDate(2026, 12, 10))).toMatchObject({ years: 4, months: 11 });
  });
  it("finds the next birthday, including 29 February", () => {
    expect(nextOccurrence(utcDate(1990, 12, 12), TODAY)).toEqual(utcDate(2026, 12, 12));
    expect(nextOccurrence(utcDate(1990, 12, 9), TODAY)).toEqual(utcDate(2027, 12, 9));
    expect(nextOccurrence(utcDate(1992, 2, 29), TODAY)).toEqual(utcDate(2027, 2, 28));
  });
  it("lists upcoming birthdays, anniversaries and probation ends, soonest first, skipping leavers", () => {
    const list = [
      { id: "a", name: "Asha", dateOfBirth: utcDate(1990, 12, 12), joinedOn: utcDate(2024, 12, 11), probationEndsOn: null, status: "ACTIVE" },
      { id: "b", name: "Bala", dateOfBirth: utcDate(1991, 6, 1), joinedOn: utcDate(2026, 6, 10), probationEndsOn: utcDate(2026, 12, 10), status: "ACTIVE" },
      { id: "c", name: "Chitra", dateOfBirth: utcDate(1990, 12, 11), joinedOn: null, probationEndsOn: null, status: "EXITED" },
      { id: "d", name: "Dev", dateOfBirth: null, joinedOn: utcDate(2026, 12, 11), probationEndsOn: null, status: "ACTIVE" }, // joined this year: no 0-year anniversary
    ];
    const out = upcomingHrDates(list, TODAY, 7);
    expect(out.map((e) => `${e.kind}:${e.name}:${e.inDays}`)).toEqual(["probation:Bala:0", "anniversary:Asha:1", "birthday:Asha:2"]);
    expect(out.find((e) => e.kind === "anniversary")?.years).toBe(2);
  });
});

describe("parseEmployee", () => {
  const good = { name: " Priya  Nair ", email: "Priya@Example.com", phone: "98450 12345", joinedOn: "2024-02-01", dateOfBirth: "1992-06-15", gender: "Female", noticeDays: "60", annualCtc: "12,00,000" };
  it("cleans a good record", () => {
    const r = parseEmployee(good, { allowSalary: true, today: TODAY });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data).toMatchObject({ name: "Priya Nair", email: "priya@example.com", noticeDays: 60, annualCtc: 1200000, joinedOn: utcDate(2024, 2, 1) });
  });
  it("drops pay for a role that may not set it", () => {
    const r = parseEmployee(good, { allowSalary: false, today: TODAY });
    expect(r.ok && r.data.annualCtc).toBeNull();
  });
  it("reports each bad field", () => {
    const r = parseEmployee({ name: "A", email: "nope", phone: "123", joinedOn: "32/01/2026", dateOfBirth: "2020-01-01", gender: "x", noticeDays: "-3", annualCtc: "lots" }, { allowSalary: true, today: TODAY });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(["annualCtc", "dateOfBirth", "email", "gender", "joinedOn", "name", "noticeDays", "phone"]);
  });
  it("will not accept probation ending before joining", () => {
    const r = parseEmployee({ name: "Priya", joinedOn: "2026-06-01", probationEndsOn: "2026-05-01" }, { allowSalary: false, today: TODAY });
    expect(r.ok).toBe(false);
  });
});

describe("readEmployeeCsv", () => {
  it("imports the template as it is", () => {
    const r = readEmployeeCsv(TEMPLATE_CSV, { allowSalary: false, existingCodes: [], today: TODAY });
    expect(r.errors).toEqual([]);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]!.data.empCode).toBe("EMP-001");
  });
  it("accepts other spellings of the headings and reports bad rows with their line number", () => {
    const csv = "Employee Name,Employee ID,DOJ,Mobile,CTC,Favourite colour\nAsha,E1,01/04/2023,9845012345,500000,blue\nBala,E1,01/04/2023,9845012346,,\nChitra,E3,notadate,,,\n,E4,,,,\n";
    const r = readEmployeeCsv(csv, { allowSalary: true, existingCodes: ["E9"], today: TODAY });
    expect(r.unknownColumns).toEqual(["Favourite colour"]);
    expect(r.rows.map((x) => x.data.name)).toEqual(["Asha"]);
    expect(r.errors.map((e) => e.line)).toEqual([3, 4, 5]);
    expect(r.errors[0]!.message).toMatch(/already used/);
  });
  it("blocks codes already in the client, and says when salary was ignored", () => {
    const r = readEmployeeCsv("name,empCode,ctc\nAsha,E9,500000\n", { allowSalary: false, existingCodes: ["e9"], today: TODAY });
    expect(r.errors).toHaveLength(1);
    expect(r.ignoredSalary).toBe(true);
  });
  it("fails clearly without a name column or rows", () => {
    expect(readEmployeeCsv("email\na@b.in", { allowSalary: false, existingCodes: [] }).fatal).toMatch(/name/);
    expect(readEmployeeCsv("name", { allowSalary: false, existingCodes: [] }).fatal).toMatch(/no rows/);
  });
});

describe("job history", () => {
  const h = [
    { effectiveFrom: utcDate(2024, 2, 1), designation: "Accountant", department: "Finance", managerId: null, annualCtc: 500000 },
    { effectiveFrom: utcDate(2025, 4, 1), designation: null, department: null, managerId: "m1", annualCtc: 600000 },
    { effectiveFrom: utcDate(2027, 4, 1), designation: "Senior Accountant", department: null, managerId: null, annualCtc: 700000 },
  ];
  it("uses the latest change that has started and keeps earlier values for blank fields", () => {
    expect(currentJob(h, TODAY)).toEqual({ designation: "Accountant", department: "Finance", managerId: "m1", annualCtc: 600000 });
    expect(currentJob(h, utcDate(2027, 5, 1)).designation).toBe("Senior Accountant");
    expect(currentJob([], TODAY).designation).toBeNull();
  });
  it("shows the pay change", () => {
    expect(ctcChange(500000, 600000)).toBe("+20.0%");
    expect(ctcChange(600000, 570000)).toBe("-5.0%");
    expect(ctcChange(null, 1)).toBeNull();
  });
});

import { reminderFor } from "./reminders";

describe("reminderFor", () => {
  const ev = (kind: "birthday" | "anniversary" | "probation", inDays: number, years?: number) => ({ kind, employeeId: "e1", name: "Asha", on: utcDate(2026, 12, 17), inDays, years });
  it("announces birthdays and anniversaries on the day only", () => {
    expect(reminderFor(ev("birthday", 0), "Acme")?.title).toBe("Birthday today: Asha");
    expect(reminderFor(ev("birthday", 2), "Acme")).toBeNull();
    expect(reminderFor(ev("anniversary", 0, 1), "Acme")?.title).toBe("Work anniversary today: Asha, 1 year");
    expect(reminderFor(ev("anniversary", 0, 3), "Acme")?.title).toContain("3 years");
  });
  it("sends a probation reminder at 7 days, 1 day and on the day, each with its own key", () => {
    expect(reminderFor(ev("probation", 9), "Acme")).toBeNull();
    const a = reminderFor(ev("probation", 7), "Acme")!, b = reminderFor(ev("probation", 4), "Acme")!;
    expect(a.key).toBe(b.key); // a missed day still maps to the 7-day milestone, once
    const c = reminderFor(ev("probation", 1), "Acme")!, d = reminderFor(ev("probation", 0), "Acme")!;
    expect(new Set([a.key, c.key, d.key]).size).toBe(3);
    expect(d.title).toBe("Probation ends today: Asha");
    expect(c.title).toBe("Probation ends tomorrow: Asha");
  });
});
