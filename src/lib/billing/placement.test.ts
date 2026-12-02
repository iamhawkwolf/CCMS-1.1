import { describe, expect, it } from "vitest";
import { creditSubtotal, creditableSubtotalPaise, creditNoteGst, parseFeeTerms, placementFeePaise, placementInvoice, summarizeRevenue } from "./placement";

describe("placementFeePaise", () => {
  it("is a percentage of the annual CTC, in paise", () => {
    expect(placementFeePaise({ kind: "PERCENT", percent: 8.33, fixedPaise: null }, 1200000)).toBe(9_996_000); // ₹99,960
    expect(placementFeePaise({ kind: "PERCENT", percent: 10, fixedPaise: null }, 777777)).toBe(7_777_770);
  });
  it("or a fixed fee", () => {
    expect(placementFeePaise({ kind: "FIXED", percent: null, fixedPaise: 5_000_000 }, 1200000)).toBe(5_000_000);
  });
  it("is null with no terms, a zero fee, or no CTC", () => {
    expect(placementFeePaise({ kind: null, percent: null, fixedPaise: null }, 1200000)).toBeNull();
    expect(placementFeePaise({ kind: "PERCENT", percent: 0, fixedPaise: null }, 1200000)).toBeNull();
    expect(placementFeePaise({ kind: "PERCENT", percent: 8, fixedPaise: null }, 0)).toBeNull();
    expect(placementFeePaise({ kind: "FIXED", percent: null, fixedPaise: null }, 1000)).toBeNull();
  });
});

describe("parseFeeTerms", () => {
  it("reads a percentage with its payment terms and guarantee", () => {
    expect(parseFeeTerms({ kind: "PERCENT", percent: "8.33", termsDays: "45", guaranteeDays: "60" })).toEqual({ ok: true, value: { kind: "PERCENT", percent: 8.33, fixedPaise: null, termsDays: 45, guaranteeDays: 60 } });
  });
  it("reads a fixed fee in rupees and defaults to 30 and 90 days", () => {
    expect(parseFeeTerms({ kind: "FIXED", fixed: "50,000".replace(",", "") })).toEqual({ ok: true, value: { kind: "FIXED", percent: null, fixedPaise: 5_000_000, termsDays: 30, guaranteeDays: 90 } });
  });
  it("accepts no fee terms at all", () => {
    expect(parseFeeTerms({ kind: "" })).toEqual({ ok: true, value: { kind: null, percent: null, fixedPaise: null, termsDays: 30, guaranteeDays: 90 } });
  });
  it.each([
    [{ kind: "SOMETIMES" }], [{ kind: "PERCENT", percent: "0" }], [{ kind: "PERCENT", percent: "101" }], [{ kind: "PERCENT", percent: "8.333" }], [{ kind: "PERCENT" }],
    [{ kind: "FIXED", fixed: "-5" }], [{ kind: "FIXED" }], [{ kind: "FIXED", fixed: "5000", termsDays: "500" }], [{ kind: "FIXED", fixed: "5000", guaranteeDays: "9999" }],
  ])("refuses %j", (o) => {
    expect(parseFeeTerms(o).ok).toBe(false);
  });
});

describe("placementInvoice", () => {
  const base = { feePaise: 9_996_000, issue: new Date("2026-12-10T06:00:00Z"), termsDays: 30, candidate: "Priya Nair", designation: "Senior Accountant", ctc: 1200000, terms: { kind: "PERCENT" as const, percent: 8.33 } };
  it("splits GST within a state and uses IGST between states", () => {
    const same = placementInvoice({ ...base, supplierState: "KA", clientState: "KA" });
    expect(same).toMatchObject({ subtotalPaise: 9_996_000, cgstPaise: 899_640, sgstPaise: 899_640, igstPaise: 0, totalPaise: 11_795_280 });
    const other = placementInvoice({ ...base, supplierState: "KA", clientState: "MH" });
    expect(other).toMatchObject({ cgstPaise: 0, sgstPaise: 0, igstPaise: 1_799_280, totalPaise: 11_795_280 });
  });
  it("describes the fee and sets the due date from the payment terms", () => {
    const inv = placementInvoice({ ...base, supplierState: "KA", clientState: "KA" });
    expect(inv.description).toBe("Placement fee: Senior Accountant, Priya Nair (8.33% of CTC ₹12,00,000)");
    expect(inv.dueDate.toISOString()).toBe("2027-01-09T06:00:00.000Z");
    expect(placementInvoice({ ...base, supplierState: "KA", clientState: "KA", terms: { kind: "FIXED", percent: null } }).description).toContain("fixed fee");
  });
});

describe("credit notes", () => {
  it("can credit up to the invoice's subtotal, net of earlier credits", () => {
    expect(creditableSubtotalPaise(10_000_000, [])).toBe(10_000_000);
    expect(creditableSubtotalPaise(10_000_000, [4_000_000, 1_000_000])).toBe(5_000_000);
    expect(creditableSubtotalPaise(10_000_000, [12_000_000])).toBe(0);
  });
  it("turns a share into a subtotal and refuses too much", () => {
    expect(creditSubtotal(10_000_000, [], "50")).toEqual({ ok: true, value: 5_000_000 });
    expect(creditSubtotal(10_000_000, [6_000_000], "50").ok).toBe(false);
    expect(creditSubtotal(10_000_000, [10_000_000], "10").ok).toBe(false);
    for (const bad of ["0", "-5", "101", "lots", ""]) expect(creditSubtotal(10_000_000, [], bad).ok, bad).toBe(false);
  });
  it("reverses the same GST split as the invoice", () => {
    expect(creditNoteGst(5_000_000, "KA", "KA")).toMatchObject({ cgstPaise: 450_000, sgstPaise: 450_000, igstPaise: 0, totalPaise: 5_900_000 });
    expect(creditNoteGst(5_000_000, "KA", "TN")).toMatchObject({ igstPaise: 900_000, totalPaise: 5_900_000 });
  });
});

describe("summarizeRevenue", () => {
  const rows = [
    { clientId: "a", clientName: "Acme", billedPaise: 10_000_000, paidPaise: 11_800_000, creditedPaise: 0 },
    { clientId: "a", clientName: "Acme", billedPaise: 5_000_000, paidPaise: 0, creditedPaise: 2_500_000 },
    { clientId: "z", clientName: "Zenith", billedPaise: 8_000_000, paidPaise: 0, creditedPaise: 0 },
  ];
  it("adds up per client and overall, largest net first", () => {
    const r = summarizeRevenue(rows);
    expect(r.perClient.map((c) => [c.clientName, c.placements, c.billedPaise, c.creditedPaise, c.netPaise])).toEqual([["Acme", 2, 15_000_000, 2_500_000, 12_500_000], ["Zenith", 1, 8_000_000, 0, 8_000_000]]);
    expect(r.total).toEqual({ billedPaise: 23_000_000, paidPaise: 11_800_000, creditedPaise: 2_500_000, netPaise: 20_500_000 });
  });
  it("copes with nothing", () => {
    expect(summarizeRevenue([]).total).toEqual({ billedPaise: 0, paidPaise: 0, creditedPaise: 0, netPaise: 0 });
  });
});
