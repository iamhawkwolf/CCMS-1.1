import { describe, expect, it } from "vitest";
import { readResume } from "./parse";
import { extractJobs, yearsFromJobs } from "./history";
import { TWO_PAGE } from "./fixtures/two-page";
import { TWO_LINE } from "./fixtures/two-line";
import { TITLE_FIRST } from "./fixtures/title-first";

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

describe("the title-then-company layout with a wrapped skills list", () => {
  const r = readResume(TITLE_FIRST);
  it("reads every job with its dates, the company from the line below and the title from the dated line", () => {
    expect(r.experience).toEqual([
      "Greenfield Retail Pvt. Ltd.: Operations Manager (Mar 2026 – Present)",
      "Shree Mart Stores Limited: Regional Supply Chain Lead – West (Jun 2022 – Feb 2026)",
      "Westside Retail Corporation: Store Manager (Aug 2018 – May 2022)",
    ]);
    expect(r.fields.currentCompany).toBe("Greenfield Retail Pvt. Ltd.");
    expect(r.currentTitle).toBe("Operations Manager");
    expect(r.employers).toEqual(["Shree Mart Stores Limited", "Westside Retail Corporation"]);
  });
  it("takes the city from the top of the page, not from a word in the summary", () => {
    expect(r.location).toBe("Pune");
  });
  it("reads \"8+ years\" from the summary as the total experience", () => {
    expect(r.fields.experienceYears).toBe(8);
  });
  it("joins a \"|\" skills list that wraps, so no skill is cut in two", () => {
    expect(r.skills).toEqual(expect.arrayContaining(["Demand Forecasting", "Customer Escalation Handling", "Process Improvement (Lean)", "Excel (pivot tables, lookups, forecasting)", "Power BI"]));
    expect(r.skills.every((s) => s.length >= 3 && !/&$/.test(s))).toBe(true);
  });
  it("reads the languages with their level, and the certifications", () => {
    expect(r.languages).toEqual(["English (fluent)", "Hindi", "Marathi"]);
    expect(r.certifications).toEqual(["Lean Six Sigma Green Belt", "Certified Supply Chain Professional"]);
  });
});

describe("months in work dates", () => {
  it("counts the months, so a job from October is not counted from January", () => {
    const jobs = extractJobs(["Experience", "Lead  Oct 2020 – Present", "Acme Textiles Ltd, Pune"]);
    expect(jobs[0]).toMatchObject({ startYear: 2020, startMonth: 10, current: true });
    expect(yearsFromJobs(jobs, new Date("2026-12-03"))).toBe(6);
  });
});

describe("a wrapped line that starts with a heading word", () => {
  const text = [
    "Santhosh R", "Program Manager", "PROFESSIONAL EXPERIENCE",
    "Project Operations Lead Sep 2022 – Aug 2025", "Bellad Group & Beltech AI Pvt. Ltd., Bangalore",
    "• Managed government tenders end to end, from bid identification, documentation and submission through evaluation,",
    "award and compliance follow-through.",
    "Project Coordinator, Office of the Vice-Chancellor Oct 2020 – Aug 2022", "Nrupathunga University, Bangalore",
    "• Coordinated university-wide projects.",
    "EDUCATION", "Bachelor of Computer Application – NEFT University 2021",
  ].join("\n");
  it("does not end the experience section there, so the earlier job and its employer are kept", () => {
    const r = readResume(text);
    expect(r.experience).toHaveLength(2);
    expect(r.fields.currentCompany).toBe("Bellad Group & Beltech AI Pvt. Ltd.");
    expect(r.employers).toEqual(["Nrupathunga University"]);
  });
});
