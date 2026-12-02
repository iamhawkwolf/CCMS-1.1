import { describe, expect, it } from "vitest";
import { DEFAULT_FILTER, buildCandidateWhere, candidateOrderBy, isFiltered, parseSearch, serializeSearch, type CandidateFilter } from "./search";

describe("parseSearch", () => {
  it("defaults to everyone, recent first", () => {
    expect(parseSearch({})).toEqual(DEFAULT_FILTER);
    expect(isFiltered(DEFAULT_FILTER)).toBe(false);
  });
  it("ignores junk", () => {
    expect(parseSearch({ expMin: "abc", ctcMax: "-5", sort: "random", consent: "maybe", dns: "x", tag: "!!" })).toEqual(DEFAULT_FILTER);
  });
  it("round-trips", () => {
    const f: CandidateFilter = { q: "priya", skills: "Tally, GST", location: "Pune", expMin: 3, expMax: 8, ctcMin: 400000, ctcMax: 900000, tag: "payroll", consent: "recorded", dns: "hide", sort: "ctc" };
    expect(parseSearch(Object.fromEntries(new URLSearchParams(serializeSearch(f))))).toEqual(f);
    expect(isFiltered(f)).toBe(true);
    expect(isFiltered({ ...DEFAULT_FILTER, sort: "name" })).toBe(false);
  });
});

describe("buildCandidateWhere", () => {
  const where = (f: Partial<CandidateFilter>) => buildCandidateWhere({ ...DEFAULT_FILTER, ...f }, "co1");
  it("always starts from the consultancy", () => {
    expect(where({})).toEqual({ consultancyId: "co1" });
  });
  it("free text looks at name, email and company, and at phone digits when it has enough", () => {
    const and = where({ q: "+91 98450" }).AND as Array<{ OR: unknown[] }>;
    expect(and[0]!.OR).toHaveLength(4);
    expect(and[0]!.OR[3]).toEqual({ phoneKey: { contains: "98450" } });
    expect((where({ q: "Priya" }).AND as Array<{ OR: unknown[] }>)[0]!.OR).toHaveLength(3);
  });
  it("skills must all match, ignoring case", () => {
    expect(where({ skills: "Tally, GST , tally" }).AND).toEqual([{ skillKeys: { hasEvery: ["tally", "gst"] } }]);
  });
  it("ranges and flags", () => {
    expect(where({ expMin: 3, expMax: 8, ctcMax: 900000, tag: "payroll", consent: "missing", dns: "only", location: "pune" }).AND).toEqual([
      { location: { contains: "pune", mode: "insensitive" } },
      { experienceYears: { gte: 3 } },
      { experienceYears: { lte: 8 } },
      { expectedCtc: { lte: 900000 } },
      { tags: { has: "payroll" } },
      { consentAt: null },
      { doNotSubmit: true },
    ]);
  });
  it("sorts", () => {
    expect(candidateOrderBy("experience")[0]).toEqual({ experienceYears: { sort: "desc", nulls: "last" } });
    expect(candidateOrderBy("recent")).toEqual([{ createdAt: "desc" }]);
  });
});
