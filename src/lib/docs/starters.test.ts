import { describe, expect, it } from "vitest";
import { STARTERS } from "./starters";
import { fieldDef, FIELDS, sampleData } from "./fields";
import { renderText, usedFields, validateTemplate } from "./template";
import { parseBlocks, plain } from "./blocks";
import { renderPdf } from "./pdf";

const known = new Set(FIELDS.map((x) => x.path));

describe("starter templates", () => {
  it("cover the six kinds once each", () => {
    expect(STARTERS.map((s) => s.kind).sort()).toEqual(["APPOINTMENT", "EXPERIENCE", "INCREMENT", "OFFER", "RELIEVING", "WARNING"]);
  });

  for (const s of STARTERS) {
    describe(s.name, () => {
      it("has no syntax problems and uses only listed fields", () => {
        expect(validateTemplate(s.title, s.body)).toEqual([]);
        for (const u of usedFields(s.title, s.body)) expect(known.has(u.path), `${u.path} is not in the field list`).toBe(true);
      });

      it("renders completely with sample data, and the rest of the letter stays when optional fields are empty", () => {
        const uses = usedFields(s.title, s.body);
        const sample = sampleData(uses.map((u) => u.path));
        const full = renderText(s.body, sample);
        expect(full.missing).toEqual([]);
        expect(full.text).not.toMatch(/\{\{|\}\}/);
        const required = Object.fromEntries(uses.filter((u) => u.required).map((u) => [u.path, sample[u.path]!]));
        const lean = renderText(s.body, required);
        expect(lean.missing).toEqual([]);
        expect(parseBlocks(lean.text).length).toBeGreaterThan(3);
      });

      it("makes a PDF with the signature block and the title", async () => {
        const uses = usedFields(s.title, s.body);
        const data = sampleData(uses.map((u) => u.path));
        const blocks = parseBlocks(renderText(s.body, data).text);
        expect(blocks.some((b) => b.type === "signature")).toBe(true);
        const res = await renderPdf({ title: plain([{ text: renderText(s.title, data).text, bold: true }]), blocks, brand: { name: "Acme HR", address: null, contact: null, color: null }, signature: { image: null, name: "Santhosh R", title: "Director" }, createdAt: new Date() });
        expect(res.warnings).toEqual([]);
        expect(res.pages).toBeGreaterThanOrEqual(1);
      });
    });
  }

  it("the offer letter shows the CTC in figures and words, and drops the optional rows when empty", () => {
    const offer = STARTERS.find((x) => x.kind === "OFFER")!;
    const uses = usedFields(offer.title, offer.body);
    const sample = sampleData(uses.map((u) => u.path));
    const text = renderText(offer.body, sample).text;
    expect(text).toContain("₹12,00,000 (Rupees Twelve Lakh Only)");
    expect(text).toContain("04 January 2027");
    const noOptional = renderText(offer.body, { ...sample, "offer.department": "", "offer.location": "", "offer.validTill": "" }).text;
    expect(noOptional).not.toContain("Department");
    expect(noOptional).toContain("Please sign and return a copy of this letter to confirm your acceptance.");
    expect(noOptional).not.toContain("valid until");
    expect(fieldDef("offer.ctc").type).toBe("money");
  });
});
