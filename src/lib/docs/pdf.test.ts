import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractText, getDocumentProxy } from "unpdf";
import { parseBlocks } from "./blocks";
import { renderPdf } from "./pdf";

const brand = { name: "Acme HR Advisors", address: "12 MG Road, Bengaluru 560001", contact: "hello@acmehr.in · 080 4000 1200", color: "#1463c8" };
// 1x1 transparent PNG
const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"));

const textOf = async (bytes: Uint8Array): Promise<{ text: string; pages: number }> => {
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  const { text, totalPages } = await extractText(pdf, { mergePages: true });
  return { text, pages: totalPages };
};

describe("renderPdf", () => {
  it("draws a letter with the rupee sign, letterhead, title, footer and signature block", async () => {
    const blocks = parseBlocks("Dear Priya,\n\nYour annual CTC is **₹12,00,000** (Rupees Twelve Lakh Only).\n\n- One\n- Two\n\n| Item | Amount |\n|---|---|\n| Basic | ₹5,00,000 |\n\nYours sincerely,\n\n[[signature]]");
    const res = await renderPdf({ title: "Offer of Employment", blocks, brand, logo: { bytes: PNG, kind: "png" }, signature: { image: { bytes: PNG, kind: "png" }, name: "Santhosh R", title: "Director" }, ref: "AHR/OFF/014", createdAt: new Date("2026-12-05T10:00:00Z") });
    expect(res.warnings).toEqual([]);
    expect(Buffer.from(res.bytes.slice(0, 5)).toString()).toBe("%PDF-");
    const { text, pages } = await textOf(res.bytes);
    expect(pages).toBe(1);
    for (const s of ["Offer of Employment", "₹12,00,000", "Acme HR Advisors", "12 MG Road", "Dear Priya", "Basic", "₹5,00,000", "Santhosh R", "Director", "Ref AHR/OFF/014", "Page 1 of 1"]) expect(text).toContain(s);
    if (process.env.WRITE_SAMPLE_PDF) writeFileSync(process.env.WRITE_SAMPLE_PDF, res.bytes);
  });

  it("flows long text over several pages with a running header and correct page numbers", async () => {
    const body = Array.from({ length: 60 }, (_, i) => `Paragraph ${i + 1}. ` + "The quick brown fox jumps over the lazy dog. ".repeat(6)).join("\n\n");
    const res = await renderPdf({ title: "Long letter", blocks: parseBlocks(body), brand, createdAt: new Date() });
    const { text, pages } = await textOf(res.bytes);
    expect(pages).toBeGreaterThan(2);
    expect(text).toContain(`Page 1 of ${pages}`);
    expect(text).toContain(`Page ${pages} of ${pages}`);
    expect(text).toContain("Acme HR Advisors · Long letter");
    expect(text).toContain("Paragraph 60.");
  });

  it("starts a new page at +++, breaks long words, and does not choke on an empty body", async () => {
    const res = await renderPdf({ title: "T", blocks: parseBlocks("One\n\n+++\n\nTwo " + "x".repeat(300)), brand, createdAt: new Date() });
    expect((await textOf(res.bytes)).pages).toBe(2);
    expect((await textOf((await renderPdf({ title: "T", blocks: [], brand, createdAt: new Date() })).bytes)).pages).toBe(1);
  });

  it("replaces characters the font lacks and says so", async () => {
    const res = await renderPdf({ title: "T", blocks: parseBlocks("Name: प्रिया"), brand, createdAt: new Date() });
    expect(res.warnings.join(" ")).toMatch(/not available in the document font/);
    expect((await textOf(res.bytes)).text).toContain("Name: ?");
  });

  it("warns instead of failing on a WebP logo or a broken image", async () => {
    const webp = await renderPdf({ title: "T", blocks: [], brand, logo: { bytes: PNG, kind: "webp" }, createdAt: new Date() });
    expect(webp.warnings.join(" ")).toMatch(/WebP/);
    const broken = await renderPdf({ title: "T", blocks: [], brand, logo: { bytes: Uint8Array.from([1, 2, 3]), kind: "png" }, createdAt: new Date() });
    expect(broken.warnings.join(" ")).toMatch(/could not be read/);
  });

  it("leaves room for a hand signature when there is no image", async () => {
    const res = await renderPdf({ title: "T", blocks: parseBlocks("[[signature]]"), brand, signature: { image: null, name: "Asha", title: null }, createdAt: new Date() });
    expect((await textOf(res.bytes)).text).toContain("Asha");
  });
});
