import { describe, expect, it } from "vitest";
import { breakupText, canMoveOffer, checkOutcome, expiryStep, guaranteeEnd, isEditable, isLive, joiningBucket, parseBreakup, parseOfferForm, suggestBreakup, withinGuarantee } from "./rules";

const today = "2026-12-10";
const now = new Date("2026-12-10T06:00:00Z");
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const form = (o: Record<string, string> = {}) => ({ designation: "Senior Accountant", ctc: "1200000", joiningDate: "2027-01-04", validUntil: "2026-12-20", ...o });

describe("breakup", () => {
  it("suggests a split that adds up exactly, for any CTC", () => {
    for (const ctc of [1200000, 777777, 1000, 5_000_001]) {
      const b = suggestBreakup(ctc);
      expect(b.reduce((a, c) => a + c.annual, 0)).toBe(ctc);
      expect(b.every((c) => c.annual > 0)).toBe(true);
    }
    expect(suggestBreakup(1200000)).toEqual([{ name: "Basic", annual: 480000 }, { name: "House rent allowance", annual: 240000 }, { name: "Special allowance", annual: 480000 }]);
  });
  it("reads lines in a few styles and checks the total", () => {
    const r = parseBreakup("Basic: 600,000\nHRA 300000\nSpecial allowance = ₹300000", 1200000);
    expect(r).toEqual({ ok: true, value: [{ name: "Basic", annual: 600000 }, { name: "HRA", annual: 300000 }, { name: "Special allowance", annual: 300000 }] });
    expect(parseBreakup(breakupText(suggestBreakup(900000)), 900000).ok).toBe(true);
  });
  it("says by how much a breakup is out, and refuses nonsense", () => {
    const short = parseBreakup("Basic: 500000", 1200000);
    expect(!short.ok && short.error).toContain("short by ₹7,00,000");
    const over = parseBreakup("Basic: 1300000", 1200000);
    expect(!over.ok && over.error).toContain("over by ₹1,00,000");
    expect(parseBreakup("Basic lots", 1200000).ok).toBe(false);
    expect(parseBreakup("Basic: 0\nX: 1200000", 1200000).ok).toBe(false);
  });
});

describe("parseOfferForm", () => {
  it("accepts the minimum and fills a standard breakup and 90 days' guarantee", () => {
    const r = parseOfferForm(form(), today);
    expect(r.ok && r.value).toMatchObject({ designation: "Senior Accountant", ctc: 1200000, joiningDate: "2027-01-04", validUntil: "2026-12-20", guaranteeDays: 90, department: null });
    expect(r.ok && r.value.breakup).toHaveLength(3);
  });
  it.each([
    [{ designation: "A" }, "designation"],
    [{ ctc: "12 lakh" }, "CTC"],
    [{ ctc: "500" }, "CTC"],
    [{ joiningDate: "04/01/2027" }, "joining"],
    [{ validUntil: "2026-12-01" }, "passed"],
    [{ joiningDate: "2026-12-05" }, "passed"],
    [{ joiningDate: "2026-12-15", validUntil: "2026-12-20" }, "before the last day"],
    [{ probationMonths: "40" }, "Probation"],
    [{ guaranteeDays: "1000" }, "guarantee"],
    [{ breakup: "Basic: 1" }, "add up"],
  ])("refuses %j", (o, word) => {
    const r = parseOfferForm(form(o), today);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain(word);
  });
});

describe("status changes", () => {
  it("follows the path draft, client, candidate", () => {
    expect(canMoveOffer("DRAFT", "PENDING_APPROVAL")).toBe(true);
    expect(canMoveOffer("DRAFT", "SENT")).toBe(false); // it always passes through Approved, even when the client's approval is skipped
    expect(canMoveOffer("DRAFT", "APPROVED")).toBe(true); // the client already chose the candidate
    expect(canMoveOffer("CHANGES_REQUESTED", "APPROVED")).toBe(true);
    expect(canMoveOffer("PENDING_APPROVAL", "APPROVED")).toBe(true);
    expect(canMoveOffer("APPROVED", "SENT")).toBe(true);
    expect(canMoveOffer("SENT", "ACCEPTED")).toBe(true);
    expect(canMoveOffer("ACCEPTED", "DECLINED")).toBe(false);
    expect(canMoveOffer("DECLINED", "SENT")).toBe(false);
    expect(canMoveOffer("WITHDRAWN", "DRAFT")).toBe(false);
  });
  it("can be edited only before approval, and a finished offer is not live", () => {
    expect([isEditable("DRAFT"), isEditable("CHANGES_REQUESTED"), isEditable("APPROVED"), isEditable("SENT")]).toEqual([true, true, false, false]);
    expect([isLive("SENT"), isLive("ACCEPTED"), isLive("DECLINED"), isLive("LAPSED"), isLive("WITHDRAWN")]).toEqual([true, true, false, false, false]);
  });
});

describe("expiryStep", () => {
  it("reminds in the last two days and lapses the day after the last day", () => {
    expect(expiryStep("SENT", day("2026-12-20"), now)).toBe("none");
    expect(expiryStep("SENT", day("2026-12-12"), now)).toBe("remind");
    expect(expiryStep("SENT", day("2026-12-10"), now)).toBe("remind"); // today is still open
    expect(expiryStep("SENT", day("2026-12-09"), now)).toBe("lapse");
  });
  it("only chases an offer that is out with the candidate", () => {
    for (const s of ["DRAFT", "APPROVED", "ACCEPTED", "DECLINED", "LAPSED"] as const) expect(expiryStep(s, day("2026-12-01"), now), s).toBe("none");
  });
});

describe("joining and the guarantee", () => {
  it("reminds about a week before and again the day before", () => {
    expect(joiningBucket(day("2026-12-30"), now)).toBeNull();
    expect(joiningBucket(day("2026-12-17"), now)).toBe("week");
    expect(joiningBucket(day("2026-12-12"), now)).toBe("week");
    expect(joiningBucket(day("2026-12-11"), now)).toBe("day");
    expect(joiningBucket(day("2026-12-10"), now)).toBe("day");
    expect(joiningBucket(day("2026-12-09"), now)).toBeNull();
  });
  it("counts the guarantee from the joining day and includes its last day", () => {
    const ends = guaranteeEnd(day("2027-01-04"), 90);
    expect(ends.toISOString().slice(0, 10)).toBe("2027-04-04");
    expect(withinGuarantee(day("2027-04-04"), ends)).toBe(true);
    expect(withinGuarantee(day("2027-04-05"), ends)).toBe(false);
    expect(withinGuarantee(day("2027-02-01"), null)).toBe(false);
    expect(guaranteeEnd(day("2027-01-04"), 0).toISOString().slice(0, 10)).toBe("2027-01-04");
  });
});

describe("checkOutcome", () => {
  it("needs a few words", () => {
    expect(checkOutcome("decline", " ").ok).toBe(false);
    expect(checkOutcome("left", "Better offer elsewhere")).toEqual({ ok: true, value: "Better offer elsewhere" });
    expect(checkOutcome("counter", null).ok).toBe(false);
  });
});

describe("nextStep", () => {
  it("names the next move for each state", async () => {
    const { nextStep } = await import("./rules");
    expect(nextStep("DRAFT", "PENDING")).toMatch(/send it to the candidate/);
    expect(nextStep("PENDING_APPROVAL", "PENDING")).toMatch(/Waiting for the client/);
    expect(nextStep("APPROVED", "PENDING")).toMatch(/candidate/);
    expect(nextStep("SENT", "PENDING")).toMatch(/accepted/);
    expect(nextStep("ACCEPTED", "PENDING")).toMatch(/join/);
    expect(nextStep("ACCEPTED", "JOINED")).toBeNull();
    expect(nextStep("DECLINED", "PENDING")).toBeNull();
  });
});
