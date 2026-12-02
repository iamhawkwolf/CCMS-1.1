import { describe, expect, it } from "vitest";
import { buildIcs, fold } from "./ics";
import { checkFeedback, checkReason, isOpen, nextRound, noShowCounts, parseDetails, parseIstDateTime, parsePanel, parseWhen, readSlots, reminderBucket, stageAfterFeedback } from "./rules";

const now = new Date("2026-12-10T06:00:00Z"); // 11:30 IST

describe("parseIstDateTime", () => {
  it("reads a typed time as India time", () => {
    expect(parseIstDateTime("2026-12-12T15:30")?.toISOString()).toBe("2026-12-12T10:00:00.000Z");
    expect(parseIstDateTime("2026-12-12T00:00")?.toISOString()).toBe("2026-12-11T18:30:00.000Z");
  });
  it("refuses anything that is not a real time instead of moving it", () => {
    for (const bad of ["", "2026-02-31T10:00", "2026-12-12 15:30", "2026-12-12T25:00", "12/12/2026 3pm", "2026-12-12T15:30:00Z"]) expect(parseIstDateTime(bad), bad).toBeNull();
    expect(parseIstDateTime(null)).toBeNull();
  });
});

describe("parsePanel", () => {
  it("reads names and addresses, one per line, without repeats", () => {
    const r = parsePanel("Ravi Kumar <Ravi@Acme.example>\nanita@zenith.example\n\nRavi K <ravi@acme.example>");
    expect(r).toEqual({ ok: true, value: [{ name: "Ravi Kumar", email: "ravi@acme.example" }, { name: "anita", email: "anita@zenith.example" }] });
  });
  it("rejects a bad address and a crowd", () => {
    expect(parsePanel("not an email").ok).toBe(false);
    expect(parsePanel(Array.from({ length: 9 }, (_, i) => `p${i}@x.example`).join("\n")).ok).toBe(false);
    expect(parsePanel("")).toEqual({ ok: true, value: [] });
  });
});

describe("parseDetails", () => {
  const base = { mode: "VIDEO", meetingLink: "https://meet.example.com/abc", durationMins: "45" };
  it("accepts a video interview with a link", () => {
    expect(parseDetails(base)).toEqual({ ok: true, value: { durationMins: 45, mode: "VIDEO", location: null, meetingLink: "https://meet.example.com/abc", roundName: null, panel: [] } });
  });
  it("needs a link for video and a place for in person", () => {
    expect(parseDetails({ mode: "VIDEO" }).ok).toBe(false);
    expect(parseDetails({ mode: "ONSITE" }).ok).toBe(false);
    expect(parseDetails({ mode: "ONSITE", location: "Acme plant, Hosur" }).ok).toBe(true);
    expect(parseDetails({ mode: "PHONE" }).ok).toBe(true);
  });
  it("only accepts https links, and sane lengths and modes", () => {
    for (const link of ["http://meet.example.com/a", "javascript:alert(1)", "meet.example.com"]) expect(parseDetails({ ...base, meetingLink: link }).ok, link).toBe(false);
    expect(parseDetails({ ...base, durationMins: "5" }).ok).toBe(false);
    expect(parseDetails({ ...base, durationMins: "999" }).ok).toBe(false);
    expect(parseDetails({ ...base, mode: "TELEPATHY" }).ok).toBe(false);
  });
});

describe("parseWhen and readSlots", () => {
  it("must be in the future", () => {
    expect(parseWhen({ scheduledAt: "2026-12-10T14:00" }, now).ok).toBe(true);
    expect(parseWhen({ scheduledAt: "2026-12-10T09:00" }, now).ok).toBe(false);
    expect(parseWhen({}, now).ok).toBe(false);
  });
  it("reads up to six distinct slots in order and ignores blanks", () => {
    const r = readSlots({ slot1: "2026-12-12T16:00", slot2: "", slot3: "2026-12-11T10:00", slot4: "2026-12-12T16:00" }, now);
    expect(r.ok && r.value.map((d) => d.toISOString())).toEqual(["2026-12-11T04:30:00.000Z", "2026-12-12T10:30:00.000Z"]);
    expect(readSlots({}, now).ok).toBe(false);
    expect(readSlots({ slot1: "2026-12-01T10:00" }, now).ok).toBe(false);
    expect(readSlots({ slot1: "soon" }, now).ok).toBe(false);
  });
});

describe("reminderBucket", () => {
  const at = (h: number) => new Date(now.getTime() + h * 3_600_000);
  it("sends the day-before reminder from 24 to 3 hours ahead and the hour reminder in the last 90 minutes", () => {
    expect(reminderBucket(now, at(30))).toBeNull();
    expect(reminderBucket(now, at(24))).toBe("day");
    expect(reminderBucket(now, at(10))).toBe("day");
    expect(reminderBucket(now, at(2))).toBeNull();
    expect(reminderBucket(now, at(1.5))).toBe("hour");
    expect(reminderBucket(now, at(0.2))).toBe("hour");
  });
  it("never reminds about a time that has passed", () => {
    expect(reminderBucket(now, at(0))).toBeNull();
    expect(reminderBucket(now, at(-1))).toBeNull();
  });
});

describe("status, reasons and rounds", () => {
  it("only scheduled or waiting interviews can still be changed", () => {
    expect(isOpen("SCHEDULED")).toBe(true);
    expect(isOpen("AWAITING_SLOT")).toBe(true);
    for (const s of ["COMPLETED", "CANCELLED", "NO_SHOW_CANDIDATE", "NO_SHOW_PANEL"] as const) expect(isOpen(s), s).toBe(false);
  });
  it("needs a reason", () => {
    expect(checkReason(" ", "cancelled").ok).toBe(false);
    expect(checkReason("Panel unavailable", "cancelled")).toEqual({ ok: true, value: "Panel unavailable" });
  });
  it("numbers rounds and counts no-shows", () => {
    expect(nextRound([])).toBe(1);
    expect(nextRound([{ round: 1 }, { round: 2 }])).toBe(3);
    expect(noShowCounts([{ status: "COMPLETED" }, { status: "NO_SHOW_CANDIDATE" }, { status: "NO_SHOW_CANDIDATE" }, { status: "NO_SHOW_PANEL" }, { status: "SCHEDULED" }])).toEqual({ candidate: 2, panel: 1, held: 1 });
  });
});

describe("feedback", () => {
  it("needs a rating and a recommendation", () => {
    expect(checkFeedback({ rating: "0", recommendation: "ADVANCE" }).ok).toBe(false);
    expect(checkFeedback({ rating: "6", recommendation: "ADVANCE" }).ok).toBe(false);
    expect(checkFeedback({ rating: "4", recommendation: "MAYBE" }).ok).toBe(false);
    expect(checkFeedback({ rating: "4", recommendation: "ADVANCE", strengths: " clear thinker " })).toEqual({ ok: true, value: { rating: 4, strengths: "clear thinker", concerns: null, recommendation: "ADVANCE", reason: null } });
  });
  it("a rejection needs a reason, and 'other' needs words", () => {
    expect(checkFeedback({ rating: "2", recommendation: "REJECT" }).ok).toBe(false);
    expect(checkFeedback({ rating: "2", recommendation: "REJECT", reason: "OTHER" }).ok).toBe(false);
    expect(checkFeedback({ rating: "2", recommendation: "REJECT", reason: "SKILLS" }).ok).toBe(true);
  });
  it("a rejection or an offer moves the stage; the rest wait for the consultant", () => {
    expect(stageAfterFeedback("REJECT")).toBe("REJECTED");
    expect(stageAfterFeedback("OFFER")).toBe("OFFERED");
    expect(stageAfterFeedback("ADVANCE")).toBeNull();
    expect(stageAfterFeedback("HOLD")).toBeNull();
  });
});

describe("buildIcs", () => {
  const ev = { uid: "int1", start: new Date("2026-12-12T10:00:00Z"), durationMins: 45, summary: "Interview: Senior Accountant", now: new Date("2026-12-10T06:00:00Z") };
  it("writes a valid calendar entry with CRLF line ends", () => {
    const s = buildIcs({ ...ev, location: "Acme plant, Hosur", description: "Round 1;\nBring ID", url: "https://app.example.com/i/x" });
    expect(s.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(s.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(s).toContain("DTSTART:20261212T100000Z");
    expect(s).toContain("DTEND:20261212T104500Z");
    expect(s).toContain("LOCATION:Acme plant\\, Hosur");
    expect(s).toContain("DESCRIPTION:Round 1\\;\\nBring ID");
    expect(s).toContain("STATUS:CONFIRMED");
    expect(s).toContain("UID:int1@banyanroot");
    expect(s.split("\r\n").every((l) => Buffer.byteLength(l) <= 75)).toBe(true);
  });
  it("marks a cancellation so calendars drop it", () => {
    const s = buildIcs({ ...ev, cancelled: true, sequence: 3 });
    expect(s).toContain("METHOD:CANCEL");
    expect(s).toContain("STATUS:CANCELLED");
    expect(s).toContain("SEQUENCE:3");
    expect(s).toContain("SUMMARY:Cancelled: Interview: Senior Accountant");
    expect(s).not.toContain("VALARM");
  });
  it("cannot be made to add calendar lines through a title", () => {
    const s = buildIcs({ ...ev, summary: "Hi\r\nATTENDEE:mailto:evil@x.example", location: "x\r\nURL:https://evil.example" });
    expect(s).not.toMatch(/\r\nATTENDEE:/);
    expect(s.match(/\r\nURL:/g)).toBeNull();
  });
  it("folds long lines without cutting a character in half", () => {
    const folded = fold("DESCRIPTION:" + "é".repeat(80));
    for (const l of folded.split("\r\n")) expect(Buffer.byteLength(l)).toBeLessThanOrEqual(75);
    expect(folded.replace(/\r\n /g, "")).toBe("DESCRIPTION:" + "é".repeat(80));
  });
});
