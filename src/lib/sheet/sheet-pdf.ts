// A candidate's profile sheet as a branded PDF: the consultancy's letterhead and name across every page, and nothing but
// what the sheet allows (no phone, email, address, link or original resume). It is built from the same Sheet the screen
// shows, so the PDF can never carry more than the page does. The original resume is never edited or forwarded: this is a
// fresh document in the consultancy's own format.
import type { Block, Run } from "@/lib/docs/blocks";
import { renderPdf, type PdfImage, type PdfResult } from "@/lib/docs/pdf";
import type { Sheet } from "./sheet";

const r = (text: string, bold = false): Run => ({ text, bold });

/** The layout blocks for one sheet. Exported for tests. */
export function sheetBlocks(sheet: Sheet): Block[] {
  const out: Block[] = [{ type: "heading", level: 1, runs: [r(sheet.blind ? `${sheet.name} (blind profile)` : sheet.name, true)] }];
  if (sheet.facts.length) out.push({ type: "table", header: null, rows: sheet.facts.map((f) => [[r(f.label, true)], [r(f.value)]]) });
  if (sheet.pitch) { out.push({ type: "heading", level: 2, runs: [r("Why this candidate", true)] }); out.push({ type: "para", align: "left", runs: [r(sheet.pitch)] }); }
  if (sheet.reasonForChange) out.push({ type: "para", align: "left", runs: [r("Reason for change: ", true), r(sheet.reasonForChange)] });
  if (sheet.skills.length) { out.push({ type: "heading", level: 2, runs: [r("Skills", true)] }); out.push({ type: "para", align: "left", runs: [r(sheet.skills.join(" · "))] }); }
  if (sheet.education.length) { out.push({ type: "heading", level: 2, runs: [r("Education", true)] }); for (const e of sheet.education) out.push({ type: "item", marker: "•", runs: [r(e)] }); }
  if (sheet.employers.length) { out.push({ type: "heading", level: 2, runs: [r("Earlier employers", true)] }); out.push({ type: "para", align: "left", runs: [r(sheet.employers.join(", "))] }); }
  return out;
}

export interface SheetPdfInput {
  sheets: Sheet[];
  requisitionTitle: string;
  clientName: string;
  brand: { name: string; address: string | null; contact: string | null; color: string | null };
  logo: PdfImage | null;
  now: Date;
}

export async function renderSheetsPdf(input: SheetPdfInput): Promise<PdfResult & { fileName: string }> {
  const one = input.sheets.length === 1;
  const title = one ? `Candidate profile: ${input.requisitionTitle}` : `Candidate profiles: ${input.requisitionTitle}`;
  const blocks: Block[] = [{ type: "para", align: "center", runs: [r(`Prepared for ${input.clientName}`)] }];
  input.sheets.forEach((s, i) => {
    if (i > 0) blocks.push({ type: "pagebreak" });
    blocks.push(...sheetBlocks(s));
  });
  blocks.push({ type: "rule" });
  blocks.push({ type: "para", align: "center", runs: [r(`Contact details are held back by ${input.brand.name}. Please ask ${input.brand.name} to arrange any conversation with a candidate.`)] });
  const pdf = await renderPdf({ title, blocks, brand: input.brand, logo: input.logo, watermark: input.brand.name, ref: null, createdAt: input.now });
  const base = one ? input.sheets[0]!.name : input.requisitionTitle;
  const fileName = `${base.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "profile"}-profile.pdf`;
  return { ...pdf, fileName };
}
