import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  ageingBucket, ageingReport, balanceOf, checkCredit, checkLine, checkPlan, checkTds, hoursOf, invoiceTotals, isUpiId, monthLabel, paymentLinkRequest, parsePaidEvent, periodOf, planDue, planLines, planSourceKey,
  previousPeriod, razorpayConfig, statusAfter, tdsSuggestion, timeBlocks, upiUri, verifyWebhookSignature, type PlanLike,
} from "./rules";
import { creditNoteText, esc, invoiceText, receiptText } from "./documents";
import { parseBlocks } from "@/lib/docs/blocks";

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const plan = (o: Partial<PlanLike> = {}): PlanLike => ({ id: "p1", feeModel: "RETAINER", description: "HR retainer", ratePaise: 5_000_000, sac: "998512", dueDays: 15, dayOfMonth: 1, autoDraft: true, startsOn: d("2026-01-01"), endsOn: null, active: true, headcount: null, lastPeriod: null, ...o });
const at = (s: string) => new Date(`${s}T06:00:00.000Z`);

describe("balance and status", () => {
  const s = { totalPaise: 118_000, paidPaise: 0, creditedPaise: 0, tdsPaise: 0 };
  it("subtracts payments, credit and TDS", () => {
    expect(balanceOf({ ...s, paidPaise: 50_000, tdsPaise: 8_000, creditedPaise: 10_000 })).toBe(50_000);
    expect(balanceOf({ ...s, paidPaise: 999_999 })).toBe(0);
  });
  it("moves through the statuses", () => {
    expect(statusAfter("SENT", s)).toBe("SENT");
    expect(statusAfter("SENT", { ...s, paidPaise: 1 })).toBe("PARTIALLY_PAID");
    expect(statusAfter("SENT", { ...s, tdsPaise: 10_000 })).toBe("PARTIALLY_PAID");
    expect(statusAfter("PARTIALLY_PAID", { ...s, paidPaise: 108_000, tdsPaise: 10_000 })).toBe("PAID");
    expect(statusAfter("SENT", { ...s, creditedPaise: 118_000 })).toBe("VOID");
    expect(statusAfter("DRAFT", { ...s, paidPaise: 5 })).toBe("DRAFT");
    expect(statusAfter("VOID", s)).toBe("VOID");
  });
});

describe("periods", () => {
  it("names months", () => {
    expect(periodOf(at("2026-12-01"))).toBe("2026-12");
    expect(monthLabel("2026-12")).toBe("December 2026");
    expect(previousPeriod("2026-01")).toBe("2025-12");
    expect(previousPeriod("2026-12")).toBe("2026-11");
  });
  it("uses the Indian date", () => { expect(periodOf(new Date("2026-11-30T20:00:00Z"))).toBe("2026-12"); });
});

describe("when a plan drafts", () => {
  it("drafts from the chosen day, once a month", () => {
    expect(planDue(plan(), at("2026-12-01"))).toBe("2026-12");
    expect(planDue(plan({ dayOfMonth: 5 }), at("2026-12-04"))).toBeNull();
    expect(planDue(plan({ dayOfMonth: 5 }), at("2026-12-09"))).toBe("2026-12");
    expect(planDue(plan({ lastPeriod: "2026-12" }), at("2026-12-20"))).toBeNull();
  });
  it("treats the 31st as the last day of a short month", () => {
    expect(planDue(plan({ dayOfMonth: 31 }), at("2026-02-27"))).toBeNull();
    expect(planDue(plan({ dayOfMonth: 31 }), at("2026-02-28"))).toBe("2026-02");
  });
  it("respects the start, the end, off switches and fixed fees", () => {
    expect(planDue(plan({ startsOn: d("2027-01-01") }), at("2026-12-05"))).toBeNull();
    expect(planDue(plan({ endsOn: d("2026-11-30") }), at("2026-12-05"))).toBeNull();
    expect(planDue(plan({ active: false }), at("2026-12-05"))).toBeNull();
    expect(planDue(plan({ autoDraft: false }), at("2026-12-05"))).toBeNull();
    expect(planDue(plan({ feeModel: "FIXED" }), at("2026-12-05"))).toBeNull();
  });
  it("keys the invoice so a repeat is harmless", () => { expect(planSourceKey("p1", "2026-12")).toBe("plan:p1:2026-12"); });
});

describe("plan lines", () => {
  it("bills a retainer as one line", () => {
    const l = planLines(plan(), "2026-12");
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ description: "HR retainer, December 2026", quantity: 1, amountPaise: 5_000_000 });
  });
  it("bills per head", () => {
    expect(planLines(plan({ feeModel: "PER_HEAD", ratePaise: 20_000 }), "2026-12", { heads: 25 })[0]).toMatchObject({ quantity: 25, amountPaise: 500_000 });
    expect(planLines(plan({ feeModel: "PER_HEAD" }), "2026-12", { heads: 0 })).toEqual([]);
  });
  it("bills tracked time by task", () => {
    const blocks = timeBlocks([
      { id: "a", taskId: "t1", taskTitle: "Payroll", minutes: 90 }, { id: "b", taskId: "t1", taskTitle: "Payroll", minutes: 30 }, { id: "c", taskId: "t2", taskTitle: "Audit", minutes: 45 },
    ]);
    expect(blocks.map((b) => [b.title, b.minutes])).toEqual([["Audit", 45], ["Payroll", 120]]);
    const l = planLines(plan({ feeModel: "HOURLY", ratePaise: 100_000 }), "2026-12", { time: blocks });
    expect(l[0]).toMatchObject({ description: "HR retainer: Audit", quantity: 0.75, amountPaise: 75_000, timeEntryIds: ["c"] });
    expect(l[1]).toMatchObject({ quantity: 2, amountPaise: 200_000, timeEntryIds: ["a", "b"] });
    expect(hoursOf(100)).toBe(1.67);
  });
  it("splits GST by state", () => {
    expect(invoiceTotals([{ amountPaise: 100_000 }], "KA", "KA")).toMatchObject({ cgstPaise: 9_000, sgstPaise: 9_000, igstPaise: 0, totalPaise: 118_000 });
    expect(invoiceTotals([{ amountPaise: 100_000 }], "KA", "MH")).toMatchObject({ igstPaise: 18_000, totalPaise: 118_000 });
  });
});

describe("checks", () => {
  it("checks lines", () => {
    expect(checkLine({ description: "x", quantity: 1, ratePaise: 100 })).toMatch(/Describe/);
    expect(checkLine({ description: "Fee", quantity: 0, ratePaise: 100 })).toMatch(/Quantity/);
    expect(checkLine({ description: "Fee", quantity: 1, ratePaise: 0 })).toMatch(/Rate/);
    expect(checkLine({ description: "Fee", quantity: 1.5, ratePaise: 100 })).toBeNull();
  });
  it("checks plans", () => {
    const ok = { feeModel: "RETAINER", description: "Retainer", ratePaise: 100, dueDays: 15, dayOfMonth: 1, sac: "998512", headcount: null };
    expect(checkPlan(ok)).toBeNull();
    expect(checkPlan({ ...ok, feeModel: "X" })).toMatch(/billed/);
    expect(checkPlan({ ...ok, ratePaise: 0 })).toMatch(/rate/);
    expect(checkPlan({ ...ok, dayOfMonth: 32 })).toMatch(/day of the month/);
    expect(checkPlan({ ...ok, sac: "ab" })).toMatch(/SAC/);
    expect(checkPlan({ ...ok, dueDays: 500 })).toMatch(/due days/);
    expect(checkPlan({ ...ok, headcount: 0 })).toMatch(/Head count/);
  });
  it("checks TDS", () => {
    expect(tdsSuggestion(100_000, 10)).toBe(10_000);
    expect(checkTds({ amountPaise: null, balancePaise: 100, alreadyPaise: 0 })).toMatch(/Enter/);
    expect(checkTds({ amountPaise: 200, balancePaise: 100, alreadyPaise: 0 })).toMatch(/more than/);
    expect(checkTds({ amountPaise: 150, balancePaise: 100, alreadyPaise: 50 })).toBeNull();
  });
  it("checks credit notes and taxes them like the invoice", () => {
    const base = { supplierState: "KA", placeOfSupply: "KA", reason: "Service not delivered", balancePaise: 118_000 };
    expect(checkCredit({ ...base, subtotalPaise: 100_000 })).toMatchObject({ gst: { cgstPaise: 9_000, sgstPaise: 9_000, totalPaise: 118_000 } });
    expect(checkCredit({ ...base, subtotalPaise: 100_001 })).toMatchObject({ error: expect.stringMatching(/more than what is still owed/) });
    expect(checkCredit({ ...base, subtotalPaise: 100, reason: "no" })).toMatchObject({ error: expect.stringMatching(/why/) });
    expect(checkCredit({ ...base, subtotalPaise: null })).toMatchObject({ error: expect.stringMatching(/Enter/) });
  });
});

describe("ageing", () => {
  const now = at("2026-12-31");
  it("buckets by days past due", () => {
    expect(ageingBucket(d("2027-01-05"), now)).toBe("CURRENT");
    expect(ageingBucket(d("2026-12-31"), now)).toBe("CURRENT");
    expect(ageingBucket(d("2026-12-30"), now)).toBe("D0_30");
    expect(ageingBucket(d("2026-12-01"), now)).toBe("D0_30");
    expect(ageingBucket(d("2026-11-30"), now)).toBe("D31_60");
    expect(ageingBucket(d("2026-11-01"), now)).toBe("D31_60");
    expect(ageingBucket(d("2026-10-31"), now)).toBe("D60_PLUS");
  });
  it("totals by client and bucket and skips settled ones", () => {
    const r = ageingReport([
      { clientId: "a", clientName: "Acme", dueDate: d("2026-12-10"), balancePaise: 100 }, { clientId: "a", clientName: "Acme", dueDate: d("2026-09-01"), balancePaise: 300 },
      { clientId: "b", clientName: "Beta", dueDate: d("2027-01-10"), balancePaise: 50 }, { clientId: "b", clientName: "Beta", dueDate: d("2026-01-10"), balancePaise: 0 },
    ], now);
    expect(r.rows.map((x) => x.client)).toEqual(["Acme", "Beta"]);
    expect(r.rows[0]!.buckets).toEqual({ CURRENT: 0, D0_30: 100, D31_60: 0, D60_PLUS: 300 });
    expect(r.totals).toEqual({ CURRENT: 50, D0_30: 100, D31_60: 0, D60_PLUS: 300 });
    expect(r.total).toBe(450);
  });
});

describe("UPI and Razorpay", () => {
  it("builds a UPI link", () => {
    const u = upiUri({ vpa: "demohr@okhdfc", payee: "Demo HR Services", amountPaise: 118_050, note: "INV/2026-27/0007" })!;
    expect(u.startsWith("upi://pay?")).toBe(true);
    expect(u).toContain("pa=demohr%40okhdfc");
    expect(u).toContain("am=1180.50");
    expect(u).toContain("cu=INR");
    expect(u).toContain("pn=Demo%20HR%20Services");
  });
  it("gives no link without a valid id or an amount", () => {
    expect(upiUri({ vpa: null, payee: "x", amountPaise: 100, note: "n" })).toBeNull();
    expect(upiUri({ vpa: "not a upi id", payee: "x", amountPaise: 100, note: "n" })).toBeNull();
    expect(upiUri({ vpa: "a@b", payee: "x", amountPaise: 100, note: "n" })).toBeNull();
    expect(upiUri({ vpa: "demo@okhdfc", payee: "x", amountPaise: 0, note: "n" })).toBeNull();
    expect(isUpiId("name.surname@ybl")).toBe(true);
  });
  it("needs both Razorpay keys", () => {
    expect(razorpayConfig({})).toBeNull();
    expect(razorpayConfig({ RAZORPAY_KEY_ID: "k" })).toBeNull();
    expect(razorpayConfig({ RAZORPAY_KEY_ID: "k", RAZORPAY_KEY_SECRET: "s" })).toEqual({ keyId: "k", keySecret: "s" });
  });
  it("asks Razorpay for the amount owed with no messages sent by them", () => {
    const r = paymentLinkRequest({ invoiceId: "inv1", number: "INV/1", amountPaise: 118_000, clientName: "Acme", email: "a@acme.test", phone: "+91 98765 43210" });
    expect(r).toMatchObject({ amount: 118_000, currency: "INR", accept_partial: false, reference_id: "inv1", notify: { sms: false, email: false }, customer: { name: "Acme", email: "a@acme.test", contact: "+919876543210" } });
  });
  it("checks the webhook signature", () => {
    const body = '{"event":"payment_link.paid"}';
    const sig = createHmac("sha256", "whsec").update(body).digest("hex");
    expect(verifyWebhookSignature(body, sig, "whsec")).toBe(true);
    expect(verifyWebhookSignature(body, sig, "other")).toBe(false);
    expect(verifyWebhookSignature(body + " ", sig, "whsec")).toBe(false);
    expect(verifyWebhookSignature(body, null, "whsec")).toBe(false);
    expect(verifyWebhookSignature(body, "short", "whsec")).toBe(false);
    expect(verifyWebhookSignature(body, sig, "")).toBe(false);
  });
  it("reads a paid event", () => {
    const ev = { event: "payment_link.paid", payload: { payment_link: { entity: { id: "plink_1", notes: { invoiceId: "inv1" } } }, payment: { entity: { id: "pay_9", amount: 118_000 } } } };
    expect(parsePaidEvent(ev)).toEqual({ linkId: "plink_1", paymentId: "pay_9", amountPaise: 118_000, invoiceId: "inv1" });
    expect(parsePaidEvent({ ...ev, event: "payment.failed" })).toBeNull();
    expect(parsePaidEvent({ event: "payment_link.paid", payload: {} })).toBeNull();
    expect(parsePaidEvent(null)).toBeNull();
  });
});

describe("documents", () => {
  const supplier = { name: "Demo HR", address: "12 MG Road", gstin: "29ABCDE1234F1Z5", pan: "ABCDE1234F" };
  const client = { name: "Acme | Co", address: null, gstin: null };
  const totals = { subtotalPaise: 100_000, cgstPaise: 9_000, sgstPaise: 9_000, igstPaise: 0, totalPaise: 118_000 };
  it("escapes marks", () => {
    expect(esc("a | b * c")).toBe("a \\| b \\* c");
    expect(esc("- not a bullet")).toBe("\\- not a bullet");
    expect(esc("1. first")).toBe("1\\. first");
    expect(esc("two\nlines")).toBe("two lines");
  });
  it("writes an invoice the PDF engine can read", () => {
    const text = invoiceText({
      number: "INV/2026-27/0007", issueDate: d("2026-12-01"), dueDate: d("2026-12-16"), supplier, client, placeOfSupply: "KA", totals,
      lines: [{ description: "Retainer | December", sac: "998512", quantity: "1", ratePaise: 100_000, amountPaise: 100_000 }], creditNotes: [], tdsPaise: 10_000, paidPaise: 50_000, balancePaise: 58_000,
      notes: null, payTo: ["UPI demohr@okhdfc"], upi: "upi://x", payLink: "https://rzp.io/i/abc", cancelled: null, draft: false,
    });
    expect(text).toContain("INV/2026-27/0007");
    expect(text).toContain("998512");
    expect(text).toContain("Balance due");
    expect(text).toContain("TDS deducted");
    const blocks = parseBlocks(text);
    const table = blocks.find((b) => b.type === "table");
    expect(table && table.type === "table" && table.rows).toHaveLength(1);
    expect(table && table.type === "table" && table.rows[0]).toHaveLength(5);
  });
  it("marks a draft and a cancelled invoice", () => {
    const base = { number: "N", issueDate: d("2026-12-01"), dueDate: d("2026-12-16"), supplier, client, placeOfSupply: "MH", totals: { ...totals, cgstPaise: 0, sgstPaise: 0, igstPaise: 18_000 }, lines: [], creditNotes: [], tdsPaise: 0, paidPaise: 0, balancePaise: 118_000, notes: null, payTo: [], upi: null, payLink: null };
    expect(invoiceText({ ...base, cancelled: null, draft: true })).toContain("DRAFT");
    expect(invoiceText({ ...base, cancelled: "Wrong client", draft: false })).toContain("CANCELLED");
    expect(invoiceText({ ...base, cancelled: null, draft: false })).toContain("IGST 18%");
  });
  it("writes a receipt and a credit note", () => {
    const r = receiptText({ number: "RCT/2026-27/0001", issuedAt: d("2026-12-10"), supplier, client, invoiceNumber: "INV/1", invoiceTotalPaise: 118_000, amountPaise: 60_000, method: "UPI", reference: "UPI123", paidAt: d("2026-12-10"), balanceAfterPaise: 58_000 });
    expect(r).toContain("RCT/2026-27/0001");
    expect(r).toContain("Balance still due");
    expect(parseBlocks(r).length).toBeGreaterThan(5);
    const c = creditNoteText({ number: "CN/2026-27/0001", issuedAt: d("2026-12-10"), supplier, client, invoiceNumber: "INV/1", invoiceDate: d("2026-12-01"), reason: "Duplicate", totals });
    expect(c).toContain("CN/2026-27/0001");
    expect(c).toContain("Credit total");
  });
});

describe("the PDF engine draws them", () => {
  it("draws an invoice, a receipt and a credit note without trouble", async () => {
    const { renderPdf } = await import("@/lib/docs/pdf");
    const supplier = { name: "Demo HR", address: "12 MG Road, Bengaluru", gstin: "29ABCDE1234F1Z5", pan: "ABCDE1234F" };
    const client = { name: "Acme Manufacturing", address: "Plot 4, Peenya", gstin: "29AAAAA0000A1Z5" };
    const totals = { subtotalPaise: 2_500_000, cgstPaise: 225_000, sgstPaise: 225_000, igstPaise: 0, totalPaise: 2_950_000 };
    const text = invoiceText({
      number: "INV/2026-27/0007", issueDate: d("2026-12-01"), dueDate: d("2026-12-16"), supplier, client, placeOfSupply: "KA", totals,
      lines: [{ description: "HR retainer, December 2026", sac: "998512", quantity: "1", ratePaise: 2_500_000, amountPaise: 2_500_000 }], creditNotes: [{ number: "CN/2026-27/0001", totalPaise: 100_000 }], tdsPaise: 250_000, paidPaise: 0, balancePaise: 2_600_000,
      notes: null, payTo: ["Demo HR, A/c 50100123456789, IFSC HDFC0000123, HDFC Bank", "UPI demohr@okhdfc"], upi: null, payLink: "https://rzp.io/i/abc", cancelled: null, draft: false,
    });
    const r = await renderPdf({ title: "Tax invoice", blocks: parseBlocks(text), brand: { name: "Demo HR", address: "12 MG Road", contact: "a@b.test", color: null }, logo: null, signature: null, ref: "INV/2026-27/0007", createdAt: new Date("2026-12-01T00:00:00Z") });
    expect(r.pages).toBe(1);
    expect(r.warnings).toEqual([]);
    expect(Buffer.from(r.bytes.slice(0, 5)).toString()).toBe("%PDF-");
    const r2 = await renderPdf({ title: "Receipt", blocks: parseBlocks(receiptText({ number: "RCT/2026-27/0001", issuedAt: d("2026-12-10"), supplier, client, invoiceNumber: "INV/1", invoiceTotalPaise: 2_950_000, amountPaise: 1_000_000, method: "UPI", reference: null, paidAt: d("2026-12-10"), balanceAfterPaise: 1_950_000 })), brand: { name: "Demo HR", address: null, contact: null, color: "#1a4fa0" }, logo: null, signature: null, createdAt: new Date() });
    expect(r2.warnings).toEqual([]);
    const r3 = await renderPdf({ title: "Credit note", blocks: parseBlocks(creditNoteText({ number: "CN/2026-27/0001", issuedAt: d("2026-12-10"), supplier, client, invoiceNumber: "INV/1", invoiceDate: d("2026-12-01"), reason: "Duplicate | billing", totals })), brand: { name: "Demo HR", address: null, contact: null, color: null }, logo: null, signature: null, createdAt: new Date() });
    expect(r3.warnings).toEqual([]);
  });
});
