import { describe, expect, it } from "vitest";
import { actionItems, approvalHref, checkApprovalRequest, checkDecision, checkPrefs, checkUpload, dueState, inQuietHours, uploadKey } from "./rules";

const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a]);
const day = (s: string) => new Date(`${s}T00:00:00Z`);

describe("uploads", () => {
  const ok = { title: "Attendance, Nov", category: "ATTENDANCE", note: "", name: "att.pdf", bytes: pdf };
  it("accepts a real PDF and cleans its name", () => {
    const r = checkUpload({ ...ok, name: "att sheet<1>.pdf" });
    expect("error" in r).toBe(false);
    if (!("error" in r)) { expect(r.kind.ext).toBe("pdf"); expect(r.fileName).toBe("att sheet1.pdf"); }
  });
  it("judges the file by its bytes, not its name", () => {
    expect(checkUpload({ ...ok, name: "x.pdf", bytes: new TextEncoder().encode("<script>alert(1)</script>") })).toMatchObject({ error: expect.stringMatching(/not accepted/) });
    expect(checkUpload({ ...ok, name: "x.exe", bytes: new Uint8Array([0x4d, 0x5a, 0x90, 0]) })).toMatchObject({ error: expect.stringMatching(/not accepted/) });
  });
  it("refuses a missing title, category, file or a file over 4 MB", () => {
    expect(checkUpload({ ...ok, title: " " })).toMatchObject({ error: expect.stringMatching(/title/) });
    expect(checkUpload({ ...ok, category: "SECRET" })).toMatchObject({ error: expect.stringMatching(/what the file is/) });
    expect(checkUpload({ ...ok, bytes: null })).toMatchObject({ error: "Choose a file" });
    expect(checkUpload({ ...ok, bytes: new Uint8Array(4 * 1024 * 1024 + 1) })).toMatchObject({ error: expect.stringMatching(/4 MB/) });
  });
  it("keeps files under the company's own folder", () => expect(uploadKey("c1", "k1", "abc", "pdf")).toBe("client-uploads/c1/k1/abc.pdf"));
});

describe("approvals", () => {
  const today = day("2026-12-07");
  const base = { kind: "OFFER", title: "Offer for Priya", details: "", dueOn: null as Date | null | "invalid", today };
  it("accepts a sensible request and refuses odd ones", () => {
    expect(checkApprovalRequest(base)).toBeNull();
    expect(checkApprovalRequest({ ...base, kind: "X" })).toMatch(/what the client/);
    expect(checkApprovalRequest({ ...base, title: "ab" })).toMatch(/title/);
    expect(checkApprovalRequest({ ...base, dueOn: "invalid" })).toMatch(/real date/);
    expect(checkApprovalRequest({ ...base, dueOn: day("2026-12-01") })).toMatch(/passed/);
    expect(checkApprovalRequest({ ...base, dueOn: day("2026-12-07") })).toBeNull();
  });
  it("needs a reason when changes are asked for", () => {
    expect(checkDecision("APPROVED", "")).toBeNull();
    expect(checkDecision("CHANGES_REQUESTED", "")).toMatch(/what should change/);
    expect(checkDecision("CHANGES_REQUESTED", "Salary is too high")).toBeNull();
    expect(checkDecision("MAYBE", "")).toMatch(/Choose/);
  });
  it("links back to the record staff should open", () => {
    expect(approvalHref("INVOICE", "i1")).toBe("/app/invoices/i1");
    expect(approvalHref("NOPE", "x")).toBeNull();
    expect(approvalHref(null, null)).toBeNull();
  });
});

describe("the client's home", () => {
  it("calls an invoice overdue, due soon, upcoming or paid", () => {
    const today = day("2026-12-07");
    expect(dueState({ balancePaise: 0, dueDate: day("2026-11-01") }, today)).toBe("paid");
    expect(dueState({ balancePaise: 5, dueDate: day("2026-12-06") }, today)).toBe("overdue");
    expect(dueState({ balancePaise: 5, dueDate: day("2026-12-07") }, today)).toBe("due_soon");
    expect(dueState({ balancePaise: 5, dueDate: day("2026-12-14") }, today)).toBe("due_soon");
    expect(dueState({ balancePaise: 5, dueDate: day("2026-12-15") }, today)).toBe("upcoming");
  });
  it("lists only what is switched on and what is waiting", () => {
    const i = { toReview: 3, approvals: 1, overdueInvoices: 2, dueSoonInvoices: 0, invoicesOn: true, approvalsOn: true, reviewOn: true };
    expect(actionItems(i).map((a) => a.text)).toEqual(["1 request needs your approval", "3 candidate profiles are waiting for your review", "2 invoices are overdue"]);
    expect(actionItems({ ...i, invoicesOn: false, approvalsOn: false, reviewOn: false })).toEqual([]);
    expect(actionItems({ ...i, toReview: 1, approvals: 0, overdueInvoices: 0, dueSoonInvoices: 1 }).map((a) => a.text)).toEqual(["1 candidate profile is waiting for your review", "1 invoice is due within a week"]);
  });
});

describe("notification preferences", () => {
  it("wants both ends of quiet hours, whole hours, and not the same hour", () => {
    expect(checkPrefs({ quietStart: null, quietEnd: null })).toBeNull();
    expect(checkPrefs({ quietStart: 21, quietEnd: 7 })).toBeNull();
    expect(checkPrefs({ quietStart: 21, quietEnd: null })).toMatch(/both/);
    expect(checkPrefs({ quietStart: 24, quietEnd: 7 })).toMatch(/0 to 23/);
    expect(checkPrefs({ quietStart: 1.5, quietEnd: 7 })).toMatch(/0 to 23/);
    expect(checkPrefs({ quietStart: 8, quietEnd: 8 })).toMatch(/same hour/);
  });
  it("knows quiet hours that run past midnight", () => {
    expect(inQuietHours(22, 21, 7)).toBe(true);
    expect(inQuietHours(3, 21, 7)).toBe(true);
    expect(inQuietHours(7, 21, 7)).toBe(false);
    expect(inQuietHours(12, 21, 7)).toBe(false);
    expect(inQuietHours(13, 12, 14)).toBe(true);
    expect(inQuietHours(14, 12, 14)).toBe(false);
    expect(inQuietHours(5, null, null)).toBe(false);
  });
});
