import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { renderPdf } from "@/lib/docs/pdf";
import { buildSheet } from "./sheet";
import { renderSheetsPdf, sheetBlocks } from "./sheet-pdf";

const src = {
  name: "Priya Nair", currentCompany: "Acme Textiles", experienceYears: 6, expectedCtc: 1800000, noticeDays: 30,
  pitch: "Strong planner. Call me on +91 98450 12345 or priya.nair@gmail.com, linkedin.com/in/priyanair",
  reasonForChange: "Wants a larger team. Lives at Flat 4B, Rose Apartments.", skills: ["SAP", "Planning"], education: ["B.Tech, NIT Calicut"], employers: ["Acme Textiles"], location: "Bengaluru",
};
const brand = { name: "Banyanroot Talent", address: "12 MG Road, Bengaluru", contact: "hello@banyanroot.test", color: "#2a7f62" };
const text = (blocks: ReturnType<typeof sheetBlocks>) => JSON.stringify(blocks);

describe("profile sheet PDF", () => {
  it("carries the masked sheet only: no phone, email, link or address", () => {
    const t = text(sheetBlocks(buildSheet(src, { blind: false })));
    for (const leak of ["98450", "gmail", "priyanair", "Flat 4B", "Rose Apartments"]) expect(t).not.toContain(leak);
    expect(t).toContain("Priya Nair");
  });

  it("blind mode shows initials and no employers", () => {
    const t = text(sheetBlocks(buildSheet(src, { blind: true })));
    expect(t).not.toContain("Priya");
    expect(t).not.toContain("Acme");
    expect(t).toContain("P. N.");
  });

  it("renders one page per candidate with the consultancy's letterhead, and a watermark changes the output", async () => {
    const sheets = [buildSheet(src, { blind: false }), buildSheet({ ...src, name: "Rahul Shah" }, { blind: false })];
    const pdf = await renderSheetsPdf({ sheets, requisitionTitle: "Plant Manager", clientName: "Acme Textiles", brand, logo: null, now: new Date("2026-12-02T10:00:00Z") });
    const doc = await PDFDocument.load(pdf.bytes);
    expect(doc.getPageCount()).toBe(2);
    expect(pdf.fileName).toBe("Plant-Manager-profile.pdf");
    const plain = await renderPdf({ title: "x", blocks: sheetBlocks(sheets[0]!), brand, createdAt: new Date("2026-12-02T10:00:00Z") });
    const marked = await renderPdf({ title: "x", blocks: sheetBlocks(sheets[0]!), brand, watermark: brand.name, createdAt: new Date("2026-12-02T10:00:00Z") });
    expect(marked.bytes.length).toBeGreaterThan(plain.bytes.length);
  });

  it("names a single candidate's file after them", async () => {
    const pdf = await renderSheetsPdf({ sheets: [buildSheet(src, { blind: false })], requisitionTitle: "Plant Manager", clientName: "Acme", brand, logo: null, now: new Date() });
    expect(pdf.fileName).toBe("Priya-Nair-profile.pdf");
  });
});
