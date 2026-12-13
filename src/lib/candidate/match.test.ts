import { describe, expect, it } from "vitest";
import { MIN_SCORE, scoreCandidate, sharesPlace, suggest, type MatchCandidate, type MatchRequisition } from "./match";

const req: MatchRequisition = { skills: ["Tally", "GST filing"], location: "Bengaluru, hybrid", experienceMin: 5, experienceMax: 9, noticeMaxDays: 60, budgetMax: 900000 };
const cand = (o: Partial<MatchCandidate & { id: string; name: string; doNotSubmit: boolean }> = {}) => ({ id: "c", name: "C", doNotSubmit: false, skills: ["tally", "gst filing"], location: "Bengaluru", experienceYears: 6, noticeDays: 30, expectedCtc: 800000, ...o });

describe("sharesPlace", () => {
  it("compares place words and ignores filler", () => {
    expect(sharesPlace("Bengaluru, hybrid", "Bengaluru")).toBe(true);
    expect(sharesPlace("Pune", "Bengaluru")).toBe(false);
    expect(sharesPlace("Remote", "Remote")).toBe(false);
    expect(sharesPlace(null, "Pune")).toBe(false);
  });
});

describe("scoreCandidate", () => {
  it("gives a full match 100 with reasons", () => {
    const m = scoreCandidate(req, cand());
    expect(m.score).toBe(100);
    expect(m.gaps).toEqual([]);
    expect(m.reasons).toContain("2 of 2 skills");
  });
  it("counts partial skills and names the gaps", () => {
    const m = scoreCandidate(req, cand({ skills: ["tally"], location: "Pune", noticeDays: 90, experienceYears: 2 }));
    expect(m.score).toBe(25 + 5); // half the skills (25) plus the budget (5) out of 100
    expect(m.gaps).toEqual(expect.arrayContaining(["missing GST filing", "based in Pune", "2 years' experience", "90 days' notice"]));
  });
  it("only scores what the requisition states", () => {
    expect(scoreCandidate({ ...req, location: null, experienceMin: null, experienceMax: null, noticeMaxDays: null, budgetMax: null }, cand({ location: "Anywhere", experienceYears: 1 })).score).toBe(100);
    expect(scoreCandidate({ skills: [], location: null, experienceMin: null, experienceMax: null, noticeMaxDays: null, budgetMax: null }, cand()).score).toBe(0);
  });
  it("does not penalise missing data as a mismatch for pay", () => {
    expect(scoreCandidate({ ...req, skills: [], location: null, experienceMin: null, experienceMax: null, noticeMaxDays: null }, cand({ expectedCtc: null })).score).toBe(0);
  });
});

describe("suggest", () => {
  const pool = [cand({ id: "a", name: "Anil" }), cand({ id: "b", name: "Bela", skills: ["tally"] }), cand({ id: "c", name: "Chitra", skills: ["python"], location: "Delhi" }), cand({ id: "d", name: "Dev", doNotSubmit: true }), cand({ id: "e", name: "Esha" })];
  it("best first, skipping do-not-submit, those already on it, and weak matches", () => {
    const s = suggest(req, pool, new Set(["e"]));
    expect(s.map((x) => x.candidate.id)).toEqual(["a", "b"]);
    expect(s.every((x) => x.match.score >= MIN_SCORE)).toBe(true);
  });
  it("has nothing to go on without skills or a location", () => {
    expect(suggest({ ...req, skills: [], location: null }, pool, new Set())).toEqual([]);
  });
  it("respects the limit and breaks ties by name", () => {
    const s = suggest(req, [cand({ id: "z", name: "Zed" }), cand({ id: "a", name: "Amy" })], new Set(), 1);
    expect(s.map((x) => x.candidate.name)).toEqual(["Amy"]);
  });
});

describe("ties in score", () => {
  it("puts the one with more skills, then the shorter notice, first", () => {
    const r: MatchRequisition = { skills: ["tally", "gst"], location: null, experienceMin: null, experienceMax: null, noticeMaxDays: 90, budgetMax: null };
    const pool = [
      { id: "slow", name: "Slow", skills: ["tally", "gst"], location: null, experienceYears: 5, noticeDays: 80, expectedCtc: null, doNotSubmit: false },
      { id: "quick", name: "Quick", skills: ["tally", "gst"], location: null, experienceYears: 5, noticeDays: 15, expectedCtc: null, doNotSubmit: false },
    ];
    const s = suggest(r, pool, new Set());
    expect(s[0]!.match.score).toBe(s[1]!.match.score);
    expect(s.map((x) => x.candidate.id)).toEqual(["quick", "slow"]);
  });
});
