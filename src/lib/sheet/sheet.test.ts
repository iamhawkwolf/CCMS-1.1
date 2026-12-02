import { describe, expect, it } from "vitest";
import { SHEET_KEYS, buildSheet, cleanText, initials, type SheetSource } from "./sheet";

const src: SheetSource = {
  name: "Priya Nair", currentCompany: "Sundaram Fabrics", experienceYears: 7, expectedCtc: 850000, noticeDays: 30, location: "Bengaluru",
  pitch: "Strong in GST. Call her on 98450 12345 or priya.nair@mail.example. LinkedIn: https://linkedin.com/in/priya-nair. Priya worked at Sundaram Fabrics for 5 years.",
  reasonForChange: "Wants a bigger team. Lives at Flat 4B, Rose Apartments, Pin code 560001.",
  skills: ["Tally", "GST filing"], education: ["M.Com, Bangalore University"], employers: ["Kaveri Mills", "Brigade Garments"],
};

describe("buildSheet", () => {
  it("has exactly the allow-listed keys, and none that can reach a contact or the original resume", () => {
    const s = buildSheet(src, { blind: false });
    expect(Object.keys(s)).toEqual([...SHEET_KEYS]);
    const text = JSON.stringify(s);
    for (const secret of ["98450", "12345", "@mail", "linkedin.com", "560001", "Flat 4B", "resume", "phone", "email"]) expect(text.toLowerCase(), secret).not.toContain(secret.toLowerCase());
  });
  it("shows what a client needs to decide", () => {
    const s = buildSheet(src, { blind: false });
    expect(s.name).toBe("Priya Nair");
    expect(s.facts).toEqual([
      { label: "Experience", value: "7 years" }, { label: "Location", value: "Bengaluru" }, { label: "Current employer", value: "Sundaram Fabrics" },
      { label: "Expected CTC", value: "₹8,50,000 a year" }, { label: "Notice period", value: "30 days" },
    ]);
    expect(s.skills).toEqual(["Tally", "GST filing"]);
    expect(s.employers).toEqual(["Kaveri Mills", "Brigade Garments"]);
    expect(s.pitch).toContain("Strong in GST");
  });
  it("blind mode hides the name's parts, every employer, and mentions of them in free text", () => {
    const s = buildSheet(src, { blind: true });
    expect(s.name).toBe("P. N.");
    expect(s.employers).toEqual([]);
    expect(s.facts.map((f) => f.label)).not.toContain("Current employer");
    const text = JSON.stringify(s);
    for (const who of ["Priya", "Nair", "Sundaram", "Kaveri", "Brigade"]) expect(text, who).not.toContain(who);
    expect(s.pitch).toContain("[withheld]");
  });
  it("leaves out facts that are not known and says Immediate for no notice", () => {
    const s = buildSheet({ ...src, experienceYears: null, expectedCtc: null, noticeDays: 0, location: null, currentCompany: null }, { blind: false });
    expect(s.facts).toEqual([{ label: "Notice period", value: "Immediate" }]);
  });
});

describe("cleanText", () => {
  it("removes phones, emails, links, handles and street addresses", () => {
    const t = cleanText("Mobile +91 98450-12345, mail a.b@x.co.in, see www.site.com/cv and linkedin.com/in/x, @priya_n, house no 12 MG Road", [])!;
    expect(t).not.toMatch(/98450|a\.b@|site\.com|linkedin|priya_n|house no 12/i);
  });
  it("keeps salary figures: six digits are not a postcode", () => {
    expect(cleanText("Expects 850000 and current is 720000", [])).toBe("Expects 850000 and current is 720000");
  });
  it("returns null for nothing", () => {
    expect(cleanText("", [])).toBeNull();
    expect(cleanText("   ", [])).toBeNull();
    expect(cleanText(null)).toBeNull();
  });
  it("escapes what it redacts, so a name with regex characters cannot break it", () => {
    expect(cleanText("Worked at A.B. (Pvt) Ltd for years", ["A.B. (Pvt) Ltd"])).toBe("Worked at [withheld] for years");
  });
  it("makes initials", () => {
    expect(initials("priya nair")).toBe("P. N.");
    expect(initials("  ")).toBe("-");
  });
});
