import { describe, expect, it } from "vitest";
import { extractSkills } from "./sections";

describe("skills are not mixed up with pay and notice lines", () => {
  it("leaves out a CTC and notice line that sits under the skills", () => {
    const skills = extractSkills(["Skills", "Tally, GST filing, TDS, Month-end close, MS Excel", "Current CTC: 6,80,000 | Expected CTC: 8,00,000 | Notice period: 30 days"]);
    expect(skills).toEqual(["Tally", "GST filing", "TDS", "Month-end close", "MS Excel"]);
    expect(skills).not.toContain("days");
  });
  it("drops a bare unit or number that was cut out of a line", () => {
    expect(extractSkills(["Skills", "Tally, 30 days, 6,80,000, Payroll"])).toEqual(["Tally", "Payroll"]);
  });
});
