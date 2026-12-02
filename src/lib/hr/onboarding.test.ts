import { describe, expect, it } from "vitest";
import { utcDate } from "./dates";
import { BGV_LABEL, DEFAULT_CHECKLIST, bgvSummary, checklistProgress, dueFrom, formatChecklist, parseChecklistText, reminderDue, requestLinkState, requestStatus, readRequestItems, REQUEST_CHOICES, startsThisWeek } from "./onboarding";

const T = utcDate(2026, 12, 10);

describe("checklist text", () => {
  it("round-trips the default checklist", () => {
    const r = parseChecklistText(formatChecklist(DEFAULT_CHECKLIST));
    expect(r.errors).toEqual([]);
    expect(r.items).toEqual(DEFAULT_CHECKLIST);
  });
  it("reads aliases, defaults and skips comments", () => {
    const r = parseChecklistText("# my list\n\ndocs | x | a | 1\nIT | Email account | | -1\nasset | Laptop");
    expect(r.errors).toHaveLength(1);
    expect(r.items.map((i) => [i.category, i.owner, i.offsetDays])).toEqual([["IT", "HR consultant", -1], ["ASSET", "HR consultant", 0]]);
  });
  it("names each bad line", () => {
    const r = parseChecklistText("Forms | Sign | Me | tomorrow\nForms | X | Me | 1\nNope | Task | Me | 1");
    expect(r.errors).toHaveLength(3);
    expect(r.errors[0]).toMatch(/Line 1/);
    expect(r.errors[2]).toMatch(/Line 3.*not a category/);
  });
  it("works out due dates from the joining date", () => {
    expect(dueFrom(utcDate(2027, 1, 4), -3)).toEqual(utcDate(2027, 1, 1));
    expect(dueFrom(null, 2)).toBeNull();
  });
});

describe("progress", () => {
  it("counts done and overdue", () => {
    const p = checklistProgress([{ doneAt: T, dueOn: T }, { doneAt: null, dueOn: utcDate(2026, 12, 9) }, { doneAt: null, dueOn: utcDate(2026, 12, 11) }, { doneAt: null, dueOn: null }], T);
    expect(p).toEqual({ total: 4, done: 1, overdue: 1, percent: 25 });
    expect(checklistProgress([], T).percent).toBe(0);
  });
});

describe("document requests", () => {
  const items = REQUEST_CHOICES.filter((i) => ["id_proof", "pan", "photo"].includes(i.key));
  it("is complete once every required item has a file", () => {
    expect(requestStatus(items, []).complete).toBe(false);
    expect(requestStatus(items, ["id_proof"]).missingRequired.map((i) => i.key)).toEqual(["pan"]);
    const s = requestStatus(items, ["id_proof", "pan"]);
    expect(s.complete).toBe(true);
    expect(s.missing.map((i) => i.key)).toEqual(["photo"]);
    expect(requestStatus([], []).complete).toBe(false);
  });
  it("reads stored items defensively", () => {
    expect(readRequestItems(null)).toEqual([]);
    expect(readRequestItems([{ key: "a", label: "A", required: true }, { nope: 1 }])).toEqual([{ key: "a", label: "A", category: "OTHER", required: true }]);
  });
  it("describes the link", () => {
    const base = { expiresAt: utcDate(2026, 12, 20), revokedAt: null, completedAt: null };
    expect(requestLinkState(base, T)).toBe("ok");
    expect(requestLinkState({ ...base, expiresAt: utcDate(2026, 12, 10) }, T)).toBe("expired");
    expect(requestLinkState({ ...base, revokedAt: T }, T)).toBe("withdrawn");
    expect(requestLinkState({ ...base, completedAt: T }, T)).toBe("done");
  });
  it("reminds every two days, five times at most, and not once complete or expired", () => {
    const r = { createdAt: utcDate(2026, 12, 1), expiresAt: utcDate(2026, 12, 30), lastReminderAt: null, remindersSent: 0, completedAt: null, revokedAt: null };
    expect(reminderDue(r, utcDate(2026, 12, 2))).toBe(false);
    expect(reminderDue(r, utcDate(2026, 12, 3))).toBe(true);
    expect(reminderDue({ ...r, lastReminderAt: utcDate(2026, 12, 3), remindersSent: 1 }, utcDate(2026, 12, 4))).toBe(false);
    expect(reminderDue({ ...r, lastReminderAt: utcDate(2026, 12, 3), remindersSent: 1 }, utcDate(2026, 12, 5))).toBe(true);
    expect(reminderDue({ ...r, remindersSent: 5 }, utcDate(2026, 12, 20))).toBe(false);
    expect(reminderDue({ ...r, completedAt: T }, utcDate(2026, 12, 20))).toBe(false);
    expect(reminderDue(r, utcDate(2026, 12, 31))).toBe(false);
  });
});

describe("background checks and start dates", () => {
  it("summarises the checks", () => {
    expect(bgvSummary([]).verdict).toBe("none");
    expect(bgvSummary([{ status: "CLEAR" }, { status: "IN_PROGRESS" }]).verdict).toBe("pending");
    expect(bgvSummary([{ status: "CLEAR" }, { status: "CLEAR" }]).verdict).toBe("clear");
    expect(bgvSummary([{ status: "CLEAR" }, { status: "DISCREPANCY" }, { status: "REQUESTED" }])).toMatchObject({ verdict: "discrepancy", open: 1 });
    expect(Object.keys(BGV_LABEL)).toHaveLength(4);
  });
  it("knows who starts this week", () => {
    expect(startsThisWeek(utcDate(2026, 12, 10), T)).toBe(true);
    expect(startsThisWeek(utcDate(2026, 12, 17), T)).toBe(true);
    expect(startsThisWeek(utcDate(2026, 12, 18), T)).toBe(false);
    expect(startsThisWeek(utcDate(2026, 12, 9), T)).toBe(false);
    expect(startsThisWeek(null, T)).toBe(false);
  });
});
