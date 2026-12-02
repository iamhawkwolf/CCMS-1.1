import { describe, expect, it } from "vitest";
import { formatDateLong, formatInr, inrInWords, numberToWordsIndian, parseAmount } from "./format";
import { fieldDef, isAuto, sampleData } from "./fields";
import { escapeValue, renderText, usedFields, validateTemplate } from "./template";
import { parseBlocks, parseInline, plain } from "./blocks";

describe("format", () => {
  it("groups rupees the Indian way", () => {
    expect(formatInr("1200000")).toBe("₹12,00,000");
    expect(formatInr("₹ 12,00,000")).toBe("₹12,00,000");
    expect(formatInr("1250.5")).toBe("₹1,250.50");
    expect(formatInr("a lot")).toBe("a lot");
    expect(parseAmount("Rs. 5,000")).toBe(5000);
    expect(parseAmount("-5")).toBeNull();
  });
  it("writes amounts in Indian words", () => {
    expect(numberToWordsIndian(1250000)).toBe("Twelve Lakh Fifty Thousand");
    expect(numberToWordsIndian(10_00_00_000)).toBe("Ten Crore");
    expect(numberToWordsIndian(100_00_00_000)).toBe("One Hundred Crore");
    expect(numberToWordsIndian(999)).toBe("Nine Hundred Ninety Nine");
    expect(numberToWordsIndian(0)).toBe("Zero");
    expect(inrInWords("1200000")).toBe("Rupees Twelve Lakh Only");
    expect(inrInWords("1250.5")).toBe("Rupees One Thousand Two Hundred Fifty and Fifty Paise Only");
  });
  it("formats ISO dates and leaves bad ones alone", () => {
    expect(formatDateLong("2026-12-05")).toBe("05 December 2026");
    expect(formatDateLong("2026-02-31")).toBe("2026-02-31");
    expect(formatDateLong("next Monday")).toBe("next Monday");
  });
});

describe("fields", () => {
  it("knows listed fields and guesses the type of others by name", () => {
    expect(fieldDef("offer.ctc").type).toBe("money");
    expect(fieldDef("custom.reviewDate")).toMatchObject({ type: "date", label: "Review date" });
    expect(fieldDef("custom.bonusAmount").type).toBe("money");
    expect(fieldDef("custom.note").type).toBe("text");
    expect(isAuto("client.name")).toBe(true);
    expect(isAuto("candidate.name")).toBe(false);
    expect(sampleData(["offer.ctc", "custom.x"])).toEqual({ "offer.ctc": "1200000", "custom.x": "Sample" });
  });
});

describe("validateTemplate", () => {
  it("passes a sound template", () => {
    expect(validateTemplate("Offer for {{candidate.name}}", "Dear {{candidate.name}},\n{{#if offer.location}}\nAt {{offer.location}}\n{{/if}}")).toEqual([]);
  });
  it("reports unclosed, stray and malformed blocks with line numbers", () => {
    const a = validateTemplate("T", "x\n{{#if offer.location}}\ny");
    expect(a).toEqual([{ line: 2, message: expect.stringContaining("never closed") }]);
    expect(validateTemplate("T", "x\n{{/if}}")).toEqual([{ line: 2, message: expect.stringContaining("without a matching") }]);
    expect(validateTemplate("T", "Dear {{#if x}} sir")[0]!.message).toMatch(/own lines/);
    expect(validateTemplate("T", "{{#if}}\n{{/if}}")[0]!.message).toMatch(/needs a field name/);
  });
  it("reports bad field names and unknown formats, empty title and body", () => {
    expect(validateTemplate("T", "{{1abc}}")[0]!.message).toMatch(/not a valid field name/);
    expect(validateTemplate("T", "{{offer.ctc | shout}}")[0]!.message).toMatch(/Unknown format "shout"/);
    expect(validateTemplate(" ", "").map((i) => i.line)).toEqual([0, 1]);
    expect(validateTemplate("a\nb", "x")[0]!.message).toMatch(/one line/);
  });
});

describe("usedFields", () => {
  it("marks fields required unless every use sits inside an if block", () => {
    const u = usedFields("Offer {{candidate.name}}", "{{candidate.name}} {{offer.ctc}}\n{{#if offer.location}}\nIn {{offer.location}} and {{offer.reportingTo}}\n{{/if}}");
    const by = Object.fromEntries(u.map((x) => [x.path, x.required]));
    expect(by).toEqual({ "candidate.name": true, "offer.ctc": true, "offer.location": false, "offer.reportingTo": false });
  });
});

describe("renderText", () => {
  it("fills fields, formats by type and by explicit formatter", () => {
    const r = renderText("{{candidate.name | upper}} joins on {{offer.joiningDate}} at {{offer.ctc}} ({{offer.ctc | words}}).", { "candidate.name": "Priya Nair", "offer.joiningDate": "2027-01-04", "offer.ctc": "1200000" });
    expect(r.text).toBe("PRIYA NAIR joins on 04 January 2027 at ₹12,00,000 (Rupees Twelve Lakh Only).");
    expect(r.missing).toEqual([]);
  });
  it("lists missing fields and renders them empty", () => {
    const r = renderText("A {{x.y}} B", {});
    expect(r).toEqual({ text: "A  B", missing: ["x.y"] });
  });
  it("keeps or drops if and unless blocks, and does not count skipped fields as missing", () => {
    const src = "a\n{{#if offer.location}}\nat {{offer.location}}\n{{/if}}\n{{#unless offer.location}}\nremote\n{{/unless}}\nz".replace("{{/unless}}", "{{/if}}");
    expect(renderText(src, { "offer.location": "Pune" }).text).toBe("a\nat Pune\nz");
    const none = renderText(src, {});
    expect(none.text).toBe("a\nremote\nz");
    expect(none.missing).toEqual([]);
  });
  it("never reads values as template or layout", () => {
    const r = renderText("Name: {{candidate.name}}\n{{letter.details}}", { "candidate.name": "{{#if x}} **Bold** | a", "letter.details": "line one\n- not a bullet\n# not a heading\n1. not a list" });
    expect(r.text).not.toContain("\n- ");
    const blocks = parseBlocks(r.text);
    expect(blocks.every((b) => b.type === "para")).toBe(true);
    expect(plain((blocks[0] as { runs: { text: string; bold: boolean }[] }).runs)).toBe("Name: {{#if x}} **Bold** | a\nline one\n- not a bullet\n# not a heading\n1. not a list");
    const first = blocks[0]!;
    expect(first.type === "para" && first.runs.every((x) => !x.bold)).toBe(true);
  });
  it("escapeValue is a no-op on ordinary text", () => {
    expect(escapeValue("  Priya Nair ")).toBe("Priya Nair");
  });
});

describe("parseBlocks", () => {
  it("reads headings, paragraphs with line breaks, lists, rules and page breaks", () => {
    const b = parseBlocks("# Offer\n\nDear Priya,\nBengaluru\n\n- one\n- two\n3. three\n---\n+++\n>> 05 Dec 2026\n>< centred");
    expect(b.map((x) => x.type)).toEqual(["heading", "para", "item", "item", "item", "rule", "pagebreak", "para", "para"]);
    expect(b[1]).toMatchObject({ type: "para", align: "left" });
    expect(plain((b[1] as { runs: { text: string; bold: boolean }[] }).runs)).toBe("Dear Priya,\nBengaluru");
    expect(b[4]).toMatchObject({ marker: "3." });
    expect(b[7]).toMatchObject({ align: "right" });
    expect(b[8]).toMatchObject({ align: "center" });
  });
  it("reads bold, escapes and unclosed bold", () => {
    expect(parseInline("a **b** c")).toEqual([{ text: "a ", bold: false }, { text: "b", bold: true }, { text: " c", bold: false }]);
    expect(parseInline("2 \\* 3")).toEqual([{ text: "2 * 3", bold: false }]);
    expect(parseInline("**all bold")).toEqual([{ text: "all bold", bold: true }]);
  });
  it("reads tables with and without a header, and escaped pipes", () => {
    const withHead = parseBlocks("| Item | Amount |\n|---|---|\n| Basic | ₹5,00,000 |\n| HRA | ₹2,00,000 |");
    expect(withHead).toHaveLength(1);
    const t = withHead[0] as Extract<ReturnType<typeof parseBlocks>[number], { type: "table" }>;
    expect(t.header?.map(plain)).toEqual(["Item", "Amount"]);
    expect(t.rows.map((r) => r.map(plain))).toEqual([["Basic", "₹5,00,000"], ["HRA", "₹2,00,000"]]);
    const plainT = parseBlocks("| a | b \\| c |") [0] as typeof t;
    expect(plainT.header).toBeNull();
    expect(plainT.rows[0]!.map(plain)).toEqual(["a", "b | c"]);
  });
  it("recognises the signature mark", () => {
    expect(parseBlocks("Yours sincerely,\n\n[[signature]]").map((x) => x.type)).toEqual(["para", "signature"]);
  });
});

import { checkValue, cleanValue, linkExpiry, linkState, pdfFileName } from "./rules";
describe("rules", () => {
  it("checks typed values by field type", () => {
    expect(checkValue(fieldDef("offer.joiningDate"), "2027-01-04")).toBeNull();
    expect(checkValue(fieldDef("offer.joiningDate"), "04/01/2027")).toMatch(/Enter a date/);
    expect(checkValue(fieldDef("offer.joiningDate"), "2027-02-30")).toMatch(/real date/);
    expect(checkValue(fieldDef("offer.ctc"), "12,00,000")).toBeNull();
    expect(checkValue(fieldDef("offer.ctc"), "twelve")).toMatch(/amount/);
    expect(checkValue(fieldDef("offer.noticeDays"), "60")).toBeNull();
    expect(checkValue(fieldDef("offer.noticeDays"), "6.5")).toMatch(/whole number/);
    expect(checkValue(fieldDef("candidate.name"), "a\nb")).toMatch(/one line/);
    expect(checkValue(fieldDef("letter.reason"), "a\nb")).toBeNull();
    expect(checkValue(fieldDef("candidate.name"), "x".repeat(2001))).toMatch(/Too long/);
    expect(checkValue(fieldDef("candidate.name"), "  ")).toBeNull();
  });
  it("cleans control characters", () => {
    expect(cleanValue("a\u0000b\tc", false)).toBe("a b c");
    expect(cleanValue("a\nb\u0007", true)).toBe("a\nb");
  });
  it("works out link state and expiry", () => {
    const now = new Date("2026-12-05T10:00:00Z");
    expect(linkExpiry(now, 7).toISOString()).toBe("2026-12-12T10:00:00.000Z");
    expect(linkState({ expiresAt: linkExpiry(now, 1), revokedAt: null }, now)).toBe("active");
    expect(linkState({ expiresAt: now, revokedAt: null }, now)).toBe("expired");
    expect(linkState({ expiresAt: linkExpiry(now, 1), revokedAt: now }, now)).toBe("revoked");
  });
  it("builds safe file names", () => {
    expect(pdfFileName("Offer of Employment", 'Acme/Textiles "Pvt" Ltd')).toBe("Offer of Employment - AcmeTextiles Pvt Ltd.pdf");
    expect(pdfFileName("///")).toBe("document.pdf");
  });
});

describe("headings with typed values", () => {
  it("read back escaped marks the same way the body does", () => {
    const rendered = renderText("Letter for {{candidate.name}}", { "candidate.name": "Priya * Nair | Jr" }).text;
    expect(plain(parseInline(rendered))).toBe("Letter for Priya * Nair | Jr");
  });
});
