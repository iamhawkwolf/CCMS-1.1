import { describe, expect, it } from "vitest";
import { buildTimeline, describeEvent, type Person } from "./timeline";

const people = new Map<string, Person>([
  ["u1", { name: "Meera Iyer", isClient: false }],
  ["u2", { name: "Ravi Kumar", isClient: true }],
]);
const t = (iso: string) => new Date(iso);

describe("timeline", () => {
  it("merges requisition changes and profile stage changes, newest first", () => {
    const items = buildTimeline(
      [
        { id: "e1", kind: "CREATED", actorId: "u1", reason: null, data: { source: "PHONE" }, at: t("2026-12-01T05:00:00Z") },
        { id: "e2", kind: "HELD", actorId: "u1", reason: "Budget freeze", data: null, at: t("2026-12-05T05:00:00Z") },
      ],
      [
        { id: "p1", profileName: "Priya Nair", fromStage: null, toStage: "SUBMITTED", comment: "Profile submitted", actorId: "u1", at: t("2026-12-02T05:00:00Z") },
        { id: "p2", profileName: "Priya Nair", fromStage: "SUBMITTED", toStage: "SHORTLISTED", comment: "Good fit", actorId: "u2", at: t("2026-12-03T05:00:00Z") },
      ],
      people,
    );
    expect(items.map((i) => i.what)).toEqual(["Put on hold", "Priya Nair: Submitted to Shortlisted", "Priya Nair: profile submitted", "Requisition logged (phone call)"]);
    expect(items[0]).toMatchObject({ who: "Meera Iyer", note: "Budget freeze", tone: "dim" });
    expect(items[1]).toMatchObject({ who: "Ravi Kumar (client)", note: "Good fit", tone: "blue" });
    expect(items[2]!.note).toBeNull(); // the automatic "Profile submitted" comment is not repeated as a note
  });
  it("says System when nobody did it, and copes with a person who is gone", () => {
    const items = buildTimeline([{ id: "e1", kind: "CLOSED", actorId: null, reason: null, data: null, at: t("2026-12-09T05:00:00Z") }, { id: "e2", kind: "UPDATED", actorId: "ghost", reason: null, data: { fields: ["deadline", "priority"] }, at: t("2026-12-08T05:00:00Z") }], [], people);
    expect(items[0]).toMatchObject({ who: "System", tone: "green" });
    expect(items[1]).toMatchObject({ who: "Someone who has since left", what: "Changed deadline, priority" });
  });
  it("keeps a stable order for events at the same moment", () => {
    const at = t("2026-12-02T05:00:00Z");
    const a = buildTimeline([{ id: "e1", kind: "CREATED", actorId: "u1", reason: null, data: {}, at }], [{ id: "p1", profileName: "X", fromStage: null, toStage: "SUBMITTED", comment: null, actorId: "u1", at }], people);
    expect(a.map((i) => i.id)).toEqual(["r-e1", "p-p1"]);
  });
  it("marks joined green and rejected red", () => {
    const row = (to: "JOINED" | "REJECTED") => buildTimeline([], [{ id: to, profileName: "A", fromStage: "OFFERED", toStage: to, comment: null, actorId: "u1", at: t("2026-12-02T05:00:00Z") }], people)[0]!;
    expect(row("JOINED").tone).toBe("green");
    expect(row("REJECTED").tone).toBe("red");
  });
});

describe("describeEvent", () => {
  const ev = (kind: Parameters<typeof describeEvent>[0]["kind"], data: unknown) => describeEvent({ id: "x", kind, actorId: null, reason: null, data, at: new Date() });
  it("describes assignments", () => {
    expect(ev("ASSIGNED", { to: "Karan" }).what).toBe("Assigned to Karan");
    expect(ev("ASSIGNED", { from: "Karan", to: "Meera" }).what).toBe("Recruiter changed from Karan to Meera");
    expect(ev("ASSIGNED", { from: "Karan", to: "" }).what).toBe("Removed Karan as recruiter");
  });
  it("tells resuming from reopening", () => {
    expect(ev("REOPENED", { from: "ON_HOLD" }).what).toBe("Resumed");
    expect(ev("REOPENED", { from: "CLOSED" }).what).toBe("Reopened");
  });
  it("describes copies and cancellations", () => {
    expect(ev("CREATED", { duplicatedFrom: "Accountant" }).what).toBe('Created as a copy of "Accountant"');
    expect(ev("DUPLICATED", { newTitle: "Accountant" }).what).toBe('Copied to a new requisition ("Accountant")');
    expect(ev("CANCELLED", null)).toEqual({ what: "Cancelled", tone: "red" });
  });
  it("does not fall over on odd data", () => {
    expect(ev("UPDATED", "nonsense").what).toBe("Details updated");
    expect(ev("CREATED", null).what).toBe("Requisition logged");
  });
});
