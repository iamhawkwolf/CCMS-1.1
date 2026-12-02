import { describe, expect, it } from "vitest";
import { readResume } from "./parse";
import { extractJobs, yearsFromJobs } from "./history";
import { TWO_PAGE } from "./fixtures/two-page";
import { TWO_LINE } from "./fixtures/two-line";

describe("reading a two-page resume without AI", () => {
  const r = readResume(TWO_PAGE);

  it("finds the current employer, role and location", () => {
    expect(r.fields).toMatchObject({ name: "Sandeep Kumar Rao", currentCompany: "Nimbus Tech Solutions Pvt Ltd", experienceYears: 11, currentCtc: 2400000, expectedCtc: 3000000, noticeDays: 60 });
    expect(r.currentTitle).toBe("Senior HR Manager");
    expect(r.location).toBe("Bengaluru");
    expect(r.unsure).toEqual([]);
  });

  it("lists the whole work history, including jobs after the page break, and earlier employers without the current one", () => {
    expect(r.experience).toHaveLength(3);
    expect(r.experience[2]).toContain("Brigade Garments Exports");
    expect(r.employers).toEqual(["Kaveri Textiles Ltd", "Brigade Garments Exports"]);
  });

  it("gathers skills from every skills section, keeps brackets together, and leaves out spoken languages", () => {
    expect(r.skills).toEqual(expect.arrayContaining(["Talent Acquisition", "Statutory Compliance (PF, ESI, PT)", "Keka", "Power BI"]));
    expect(r.skills).not.toContain("English");
  });

  it("reads the summary, education and certifications", () => {
    expect(r.summary).toMatch(/^HR leader with 11 years/);
    expect(r.education).toHaveLength(2);
    expect(r.certifications).toEqual(["SHRM-CP (2019)", "Certified Payroll Professional, NIPM (2017)"]);
  });
});

describe("the company-then-title layout", () => {
  const r = readResume(TWO_LINE);
  it("reads jobs from two-line entries and numeric dates", () => {
    expect(r.experience).toEqual(["Zenith Logistics LLP: Operations Lead (03/2021 - Present)", "Sapphire Mills Pvt Ltd: Shift Supervisor (2017 - 2021)"]);
    expect(r.fields.currentCompany).toBe("Zenith Logistics LLP");
    expect(r.currentTitle).toBe("Operations Lead");
  });
  it("works out the years from the dates and says so, and reads notice in months and the city", () => {
    expect(r.fields.experienceYears).toBeGreaterThan(8);
    expect(r.unsure).toContain("experienceYears");
    expect(r.fields.noticeDays).toBe(60);
    expect(r.location).toBe("Pune");
    expect(r.skills).toContain("SAP MM");
  });
});

describe("work history helpers", () => {
  it("counts overlapping jobs once", () => {
    const now = new Date("2026-06-15");
    const jobs = [{ title: null, company: "A", period: "", startYear: 2018, endYear: 2022, current: false }, { title: null, company: "B", period: "", startYear: 2020, endYear: null, current: true }];
    expect(yearsFromJobs(jobs, now)).toBe(8.5);
    expect(yearsFromJobs([], now)).toBeNull();
  });
  it("reads \"Title, Company (dates)\" with the company as the employer, not the title", () => {
    const jobs = extractJobs(["EXPERIENCE", "Senior Payroll Executive, Prime Payroll Services (2021 - Present)", "Run payroll.", "Payroll Associate, Orbit Staffing (2017 - 2021)"]);
    expect(jobs.map((j) => [j.company, j.title])).toEqual([["Prime Payroll Services", "Senior Payroll Executive"], ["Orbit Staffing", "Payroll Associate"]]);
  });
  it("still drops the city from \"Company, City\"", () => {
    expect(extractJobs(["Experience", "Nimbus Tech Solutions Pvt Ltd, Bengaluru - Senior HR Manager (2019 - Present)"]).map((j) => [j.company, j.title])).toEqual([["Nimbus Tech Solutions Pvt Ltd", "Senior HR Manager"]]);
  });
  it("ignores bullet lines that mention years", () => {
    expect(extractJobs(["Experience", "- Worked 2019 - 2020 on a migration project", "Acme Textiles Ltd - Accountant, 2018 - 2020"]).map((j) => j.company)).toEqual(["Acme Textiles Ltd"]);
  });
});
