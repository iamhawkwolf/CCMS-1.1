import { describe, expect, it } from "vitest";
import { REJECTION_REASONS, checkClientReview, checkThreadComment, chaseStep, daysWaiting, reasonLabel, sentAfter, trackerSummary } from "./review";

describe("checkClientReview", () => {
  it("lets a shortlist or interview request through with an optional comment", () => {
    expect(checkClientReview({ to: "SHORTLISTED", reason: null, comment: "  looks good  " })).toEqual({ ok: true, value: { to: "SHORTLISTED", reason: null, comment: "looks good" } });
    expect(checkClientReview({ to: "INTERVIEW_SCHEDULED", reason: "SALARY", comment: null })).toEqual({ ok: true, value: { to: "INTERVIEW_SCHEDULED", reason: null, comment: null } });
  });
  it("needs a listed reason to reject", () => {
    expect(checkClientReview({ to: "REJECTED", reason: null, comment: null }).ok).toBe(false);
    expect(checkClientReview({ to: "REJECTED", reason: "BECAUSE", comment: "x" }).ok).toBe(false);
    expect(checkClientReview({ to: "REJECTED", reason: "SALARY", comment: null })).toEqual({ ok: true, value: { to: "REJECTED", reason: "SALARY", comment: null } });
  });
  it("'another reason' needs a few words", () => {
    expect(checkClientReview({ to: "REJECTED", reason: "OTHER", comment: " a " }).ok).toBe(false);
    expect(checkClientReview({ to: "REJECTED", reason: "OTHER", comment: "Relocation is not possible" }).ok).toBe(true);
  });
  it("never accepts a stage a client may not set", () => {
    for (const to of ["OFFERED", "JOINED", "SUBMITTED", "", "rejected"]) expect(checkClientReview({ to, reason: "SALARY", comment: null }).ok, to).toBe(false);
  });
  it("caps a long comment", () => {
    const r = checkClientReview({ to: "SHORTLISTED", reason: null, comment: "x".repeat(900) });
    expect(r.ok && r.value.comment?.length).toBe(500);
  });
  it("has a label for each reason", () => {
    for (const r of REJECTION_REASONS) expect(reasonLabel(r.key)).toBe(r.label);
    expect(reasonLabel("nope")).toBeNull();
    expect(reasonLabel(null)).toBeNull();
  });
});

describe("chaseStep", () => {
  it("is quiet before N days", () => {
    expect(chaseStep(2, 3, 0)).toBe("none");
  });
  it("goes reminder, second reminder, escalate at N, 2N and 3N", () => {
    expect(chaseStep(3, 3, 0)).toBe("first");
    expect(chaseStep(5, 3, 1)).toBe("none");
    expect(chaseStep(6, 3, 1)).toBe("second");
    expect(chaseStep(8, 3, 2)).toBe("none");
    expect(chaseStep(9, 3, 2)).toBe("escalate");
    expect(chaseStep(90, 3, 3)).toBe("none");
  });
  it("after downtime sends only the next step, never the backlog", () => {
    expect(chaseStep(30, 3, 0)).toBe("first");
    expect(chaseStep(30, 3, 1)).toBe("second");
    expect(chaseStep(30, 3, 2)).toBe("escalate");
  });
  it("treats a nonsense N as one day and counts steps", () => {
    expect(chaseStep(1, 0, 0)).toBe("first");
    expect(sentAfter("escalate")).toBe(3);
    expect(sentAfter("none")).toBe(0);
  });
});

describe("trackerSummary", () => {
  const now = new Date("2026-12-10T06:00:00Z");
  const day = (n: number) => new Date(now.getTime() - n * 86_400_000);
  const t = trackerSummary(
    [
      { id: "a", name: "Asha", stage: "SUBMITTED", submittedAt: day(5) },
      { id: "b", name: "Bina", stage: "SUBMITTED", submittedAt: day(2) },
      { id: "c", name: "Chitra", stage: "SHORTLISTED", submittedAt: day(9) },
      { id: "d", name: "Dev", stage: "JOINED", submittedAt: day(20) },
    ],
    now,
  );
  it("counts every stage in order", () => {
    expect(t.counts.map((c) => [c.stage, c.n])).toEqual([["SUBMITTED", 2], ["SHORTLISTED", 1], ["INTERVIEW_SCHEDULED", 0], ["OFFERED", 0], ["JOINED", 1], ["REJECTED", 0]]);
  });
  it("lists who is waiting, longest first", () => {
    expect(t.awaiting.map((a) => [a.name, a.days])).toEqual([["Asha", 5], ["Bina", 2]]);
    expect(t.oldestAwaitingDays).toBe(5);
    expect(trackerSummary([], now).oldestAwaitingDays).toBeNull();
    expect(daysWaiting(day(3), now)).toBe(3);
  });
});

describe("checkThreadComment", () => {
  it("needs something and bounds it", () => {
    expect(checkThreadComment("  ").ok).toBe(false);
    expect(checkThreadComment(null).ok).toBe(false);
    const r = checkThreadComment(`  ${"y".repeat(2000)}  `);
    expect(r.ok && r.value.length).toBe(1000);
  });
});
