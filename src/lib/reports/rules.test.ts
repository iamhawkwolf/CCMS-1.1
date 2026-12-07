import { describe, expect, it } from "vitest";
import { parseBlocks } from "@/lib/docs/blocks";
import { renderPdf } from "@/lib/docs/pdf";
import { checkNote, checkPlan, cleanNote, dueStep, emptyReport, isPeriod, monthLabel, parseEmails, periodBounds, previousPeriod, readData, recentPeriods, reportFileName, reportText, type ReportData } from "./rules";

const at = (s: string) => new Date(s);

describe("periods", () => {
  it("is the month before, in India's calendar", () => {
    expect(previousPeriod(at("2026-12-07T06:00:00Z"))).toBe("2026-11");
    expect(previousPeriod(at("2027-01-02T06:00:00Z"))).toBe("2026-12");
    // 1 January 00:30 IST is still 31 December in UTC
    expect(previousPeriod(at("2026-12-31T19:00:00Z"))).toBe("2026-12");
  });
  it("lists recent months newest first across a year end", () => {
    expect(recentPeriods(at("2027-02-10T06:00:00Z"), 4)).toEqual(["2027-01", "2026-12", "2026-11", "2026-10"]);
  });
  it("knows the bounds, names and validity of a month", () => {
    expect(periodBounds("2026-02")).toEqual({ from: new Date("2026-02-01T00:00:00Z"), to: new Date("2026-03-01T00:00:00Z") });
    expect(monthLabel("2026-11")).toBe("November 2026");
    expect(isPeriod("2026-13")).toBe(false);
    expect(isPeriod("2026-1")).toBe(false);
    expect(isPeriod("2026-11")).toBe(true);
  });
});

describe("when the job acts", () => {
  const plan = { enabled: true, sendDay: 5, lastPeriod: null as string | null };
  it("drafts before the send day and sends from it", () => {
    expect(dueStep(plan, at("2026-12-01T06:00:00Z"))).toEqual({ period: "2026-11", step: "draft" });
    expect(dueStep(plan, at("2026-12-04T06:00:00Z"))).toEqual({ period: "2026-11", step: "draft" });
    expect(dueStep(plan, at("2026-12-05T06:00:00Z"))).toEqual({ period: "2026-11", step: "send" });
    expect(dueStep(plan, at("2026-12-20T06:00:00Z"))).toEqual({ period: "2026-11", step: "send" });
  });
  it("does nothing once the month is done or when switched off", () => {
    expect(dueStep({ ...plan, lastPeriod: "2026-11" }, at("2026-12-09T06:00:00Z"))).toBeNull();
    expect(dueStep({ ...plan, enabled: false }, at("2026-12-09T06:00:00Z"))).toBeNull();
    expect(dueStep({ ...plan, lastPeriod: "2026-10" }, at("2026-12-09T06:00:00Z"))?.period).toBe("2026-11");
  });
});

describe("recipients and settings", () => {
  it("splits, lowercases and de-duplicates addresses and reports the bad ones", () => {
    expect(parseEmails("A@x.in, a@x.in; b@y.com nope")).toEqual({ ok: ["a@x.in", "b@y.com"], bad: ["nope"] });
  });
  const ok = { sendDay: 5, emails: ["a@x.in"], whatsapp: [], enabled: true, badEmails: [], badPhones: [] };
  it("accepts a sensible plan", () => expect(checkPlan(ok)).toBeNull());
  it("refuses a bad day, bad recipients, none at all, or too many", () => {
    expect(checkPlan({ ...ok, sendDay: 1 })).toMatch(/between 2 and 28/);
    expect(checkPlan({ ...ok, sendDay: 31 })).toMatch(/between 2 and 28/);
    expect(checkPlan({ ...ok, badEmails: ["x"] })).toMatch(/not email/);
    expect(checkPlan({ ...ok, badPhones: ["1"] })).toMatch(/not phone/);
    expect(checkPlan({ ...ok, emails: [] })).toMatch(/at least one/);
    expect(checkPlan({ ...ok, enabled: false, emails: [] })).toBeNull();
    expect(checkPlan({ ...ok, emails: Array.from({ length: 11 }, (_, i) => `a${i}@x.in`) })).toMatch(/At most/);
  });
  it("limits and cleans the note", () => {
    expect(checkNote("x".repeat(1501))).toMatch(/under/);
    expect(cleanNote("  hi\u0000 there \r\n ")).toBe("hi  there");
  });
});

const data = (over: Partial<ReportData> = {}): ReportData => ({
  ...emptyReport("2026-11", "Acme Textiles", at("2026-12-05T06:00:00Z")),
  compliance: { onTime: 3, late: 1, overdue: 1, open: 0, ratePct: 60, late_items: [{ title: "PF 2026-10", dueOn: "2026-11-15T00:00:00.000Z", outcome: "late", daysLate: 3 }, { title: "ESI", dueOn: "2026-11-15T00:00:00.000Z", outcome: "overdue", daysLate: 20 }] },
  hiring: { raised: 2, openNow: 3, submitted: 8, pendingReview: 2, placed: 1, placements: [{ name: "Priya Nair", role: "Senior Accountant", on: "2026-11-20T00:00:00.000Z" }] },
  billing: { issuedCount: 1, issuedTotalPaise: 118000, paidInMonthPaise: 50000, outstandingPaise: 118000, overduePaise: 118000, overdueCount: 1, invoices: [{ number: "INV/2026-27/0012", totalPaise: 118000, status: "SENT", dueOn: "2026-11-30T00:00:00.000Z" }] },
  people: { headcount: 42, joiners: 2, leavers: 1 },
  pending: ["2 candidate profiles are waiting for your review."],
  ...over,
});

describe("the report text", () => {
  it("puts the note first and covers every section", () => {
    const t = reportText(data(), "Busy month; ESI needs your login.");
    expect(t.indexOf("Summary")).toBeLessThan(t.indexOf("Compliance"));
    for (const s of ["## Compliance", "## Hiring", "## Invoices", "## People", "## Needs your attention", "60%", "Priya Nair", "INV/2026-27/0012", "42 employees"]) expect(t).toContain(s);
  });
  it("leaves out sections whose module is off and says so when nothing is left", () => {
    const t = reportText(data({ compliance: null, hiring: null, billing: null, people: null, pending: [] }), null);
    expect(t).toContain("Nothing to report for this month.");
    expect(t).not.toContain("## Compliance");
  });
  it("cannot be turned into markup by a name", () => {
    const t = reportText(data({ hiring: { raised: 0, openNow: 0, submitted: 0, pendingReview: 0, placed: 1, placements: [{ name: "| **x**", role: "- r", on: "2026-11-20T00:00:00.000Z" }] } }), "# not a heading");
    expect(t).toContain(String.raw`\| \*\*x\*\*`);
    expect(t).toContain(String.raw`\# not a heading`);
  });
  it("draws as a real PDF", async () => {
    const pdf = await renderPdf({ title: "Monthly report", blocks: parseBlocks(reportText(data(), "Note")), brand: { name: "Acme HR", address: null, contact: null, color: "#336699" }, logo: null, signature: null, ref: "x", createdAt: new Date() });
    expect(Buffer.from(pdf.bytes.slice(0, 5)).toString()).toBe("%PDF-");
    expect(pdf.pages).toBeGreaterThan(0);
  });
  it("reads stored data safely", () => {
    expect(readData(null, "2026-11", "Acme").compliance).toBeNull();
    expect(readData({ people: { headcount: 1, joiners: 0, leavers: 0 } }, "2026-11", "Acme").people?.headcount).toBe(1);
    expect(reportFileName("Acme / Textiles", "2026-11")).toBe("Monthly-report-2026-11-Acme-Textiles.pdf");
  });
});
