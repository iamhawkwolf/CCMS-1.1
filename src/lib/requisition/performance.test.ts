import { describe, expect, it } from "vitest";
import { buildPerformance, furthestRank, type PerfProfile, type PerfRequisition } from "./performance";

const now = new Date("2026-12-03T10:00:00Z");
const d = (s: string) => new Date(`${s}T00:00:00Z`);
const from = d("2026-09-01");

describe("furthestRank", () => {
  it("is the furthest stage reached, so a later rejection does not undo a shortlist", () => {
    expect(furthestRank("SUBMITTED", [])).toBe(0);
    expect(furthestRank("REJECTED", ["SUBMITTED", "SHORTLISTED"])).toBe(1);
    expect(furthestRank("JOINED", [])).toBe(4);
    expect(furthestRank("REJECTED", [])).toBe(0);
  });
});

describe("buildPerformance", () => {
  const reqs: PerfRequisition[] = [
    { id: "r1", ownerId: "megha", status: "OPEN", createdAt: d("2026-11-20"), deadline: d("2026-11-29") },
    { id: "r2", ownerId: "megha", status: "CLOSED", createdAt: d("2026-10-01"), deadline: null },
    { id: "r3", ownerId: "karan", status: "ON_HOLD", createdAt: d("2026-11-01"), deadline: null },
    { id: "r4", ownerId: null, status: "OPEN", createdAt: d("2026-11-25"), deadline: null },
  ];
  const profiles: PerfProfile[] = [
    { requisitionId: "r1", submittedAt: d("2026-11-22"), rank: 2, fit: 80 },
    { requisitionId: "r1", submittedAt: d("2026-11-25"), rank: 0, fit: 40 },
    { requisitionId: "r2", submittedAt: d("2026-10-03"), rank: 4, fit: null },
    { requisitionId: "r3", submittedAt: d("2026-11-10"), rank: 1, fit: 60 },
    { requisitionId: "r4", submittedAt: d("2026-11-26"), rank: 0, fit: 20 },
    { requisitionId: "r1", submittedAt: d("2026-01-05"), rank: 4, fit: 90 },
  ];
  const rows = buildPerformance(reqs, profiles, from, now, now);
  const of = (id: string | null) => rows.find((r) => r.ownerId === id)!;

  it("counts each recruiter's requisitions as of now", () => {
    expect(of("megha")).toMatchObject({ open: 1, overdue: 1, filled: 1 });
    expect(of("karan")).toMatchObject({ open: 1, overdue: 0, filled: 0 });
  });

  it("counts profiles submitted in the range by how far they got, and leaves out earlier ones", () => {
    expect(of("megha")).toMatchObject({ submitted: 3, shortlisted: 2, interviewed: 2, offered: 1, joined: 1, shortlistRate: 67 });
  });

  it("averages the match of what was submitted, ignoring profiles that could not be scored", () => {
    expect(of("megha").avgFit).toBe(60);
    expect(of("karan").avgFit).toBe(60);
  });

  it("averages the days from logging a requisition to its first submission", () => {
    expect(of("megha").avgDaysToFirst).toBe(2);
  });

  it("keeps requisitions nobody owns in their own row", () => {
    expect(of(null)).toMatchObject({ open: 1, submitted: 1, shortlistRate: 0 });
  });

  it("has no rates when nothing was submitted", () => {
    const empty = buildPerformance([reqs[0]!], [], from, now, now)[0]!;
    expect(empty).toMatchObject({ submitted: 0, shortlistRate: null, avgFit: null, avgDaysToFirst: null });
  });
});
