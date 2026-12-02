// Draws a letter as a PDF (T4.3) with pdf-lib: pure JavaScript, so it runs on a serverless host with no browser.
// Text is set in Noto Sans (SIL Open Font License, trimmed to Latin and currency in assets/fonts) so the rupee sign and
// typographic punctuation print. Characters the font lacks (for example Devanagari) are replaced with "?" and reported.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { PDFDocument, degrees, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import type { Block, Run } from "./blocks";

export type ImageKind = "png" | "jpeg" | "webp";
export interface PdfImage { bytes: Uint8Array; kind: ImageKind }

export interface PdfInput {
  title: string;
  blocks: Block[];
  brand: { name: string; address: string | null; contact: string | null; color: string | null };
  logo?: PdfImage | null;
  signature?: { image: PdfImage | null; name: string; title: string | null } | null;
  /** Printed in the footer, for example a reference number. */
  ref?: string | null;
  /** Printed faintly across every page, diagonally (used on candidate profile sheets). */
  watermark?: string | null;
  createdAt: Date;
}

export interface PdfResult { bytes: Uint8Array; pages: number; warnings: string[] }

const W = 595.28, H = 841.89;
const MX = 62, TOP = 54, BOTTOM = 70;
const BODY = 10.5, LEAD = 1.5;
const INK = rgb(0.024, 0.043, 0.043), GREY = rgb(0.4, 0.416, 0.42), LINE = rgb(0.82, 0.84, 0.85), HEADBG = rgb(0.93, 0.945, 0.95);

const fontCache: { r?: Uint8Array; b?: Uint8Array } = {};
async function fontBytes(): Promise<{ r: Uint8Array; b: Uint8Array }> {
  const dir = path.join(process.cwd(), "assets", "fonts");
  fontCache.r ??= await readFile(path.join(dir, "NotoSans-Regular.ttf"));
  fontCache.b ??= await readFile(path.join(dir, "NotoSans-Bold.ttf"));
  return { r: fontCache.r, b: fontCache.b };
}

/**
 * What we let into a PDF: Latin letters (with accents), common punctuation, currency signs and a few symbols.
 * Anything else is printed as "?" with a warning until regional-language support is added. (The full Noto Sans carries
 * Devanagari, but the PDF library cannot shape it and would crash, so the bundled font is trimmed and this guards too.)
 */
export function drawable(cp: number): boolean {
  return cp < 0x0300 || (cp >= 0x2010 && cp <= 0x2027) || (cp >= 0x2030 && cp <= 0x205e) || (cp >= 0x20a0 && cp <= 0x20cf) || cp === 0x2122 || (cp >= 0x2190 && cp <= 0x2193);
}

const hexToRgb = (hex: string | null) => {
  const m = hex && /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return rgb(0.27, 0.557, 0.925); // the standard blue
  const n = parseInt(m[1]!, 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};

interface Tok { text: string; bold: boolean; width: number; space: boolean; nl: boolean }
type Line = Tok[];

class Writer {
  pages: PDFPage[] = [];
  page!: PDFPage;
  y = 0;
  warnings = new Set<string>();
  private chars: Set<number>;
  constructor(readonly pdf: PDFDocument, readonly reg: PDFFont, readonly bold: PDFFont, readonly accent: ReturnType<typeof rgb>, readonly runningHead: string) {
    this.chars = new Set(reg.getCharacterSet().filter(drawable));
  }

  font(b: boolean): PDFFont { return b ? this.bold : this.reg; }

  /** Replaces characters the font cannot draw. */
  clean(s: string): string {
    let out = "";
    for (const ch of s.replace(/\t/g, "    ")) {
      const cp = ch.codePointAt(0)!;
      if (ch === "\n" || cp === 0x20 || this.chars.has(cp)) out += ch;
      else if (cp === 0xa0 || cp === 0x200b || cp === 0x200d || cp === 0xfeff) out += " ";
      else { out += "?"; this.warnings.add("Some characters are not available in the document font (for example Hindi or Kannada letters) and were printed as ?."); }
    }
    return out;
  }

  newPage(): void {
    this.page = this.pdf.addPage([W, H]);
    this.pages.push(this.page);
    this.y = H - TOP;
    if (this.pages.length > 1) {
      this.page.drawText(this.clean(this.runningHead), { x: MX, y: this.y - 8, size: 8, font: this.reg, color: GREY });
      this.page.drawLine({ start: { x: MX, y: this.y - 14 }, end: { x: W - MX, y: this.y - 14 }, thickness: 0.5, color: LINE });
      this.y -= 30;
    }
  }

  ensure(h: number): void { if (this.y - h < BOTTOM) this.newPage(); }

  tokens(runs: Run[], size: number, forceBold = false): Line[] {
    const toks: Tok[] = [];
    for (const r of runs) {
      const b = r.bold || forceBold;
      const f = this.font(b);
      const parts = this.clean(r.text).split("\n");
      parts.forEach((part, pi) => {
        if (pi > 0) toks.push({ text: "", bold: b, width: 0, space: false, nl: true });
        for (const piece of part.split(/( +)/)) {
          if (piece === "") continue;
          toks.push({ text: piece, bold: b, width: f.widthOfTextAtSize(piece, size), space: /^ +$/.test(piece), nl: false });
        }
      });
    }
    return toks.length ? [toks] : [[]];
  }

  /** Breaks tokens into lines no wider than maxWidth. A word longer than a line is cut by characters. */
  wrap(toks: Tok[], size: number, maxWidth: number): Line[] {
    const lines: Line[] = [];
    let cur: Line = [], w = 0;
    const push = () => { while (cur.length && cur[cur.length - 1]!.space) cur.pop(); lines.push(cur); cur = []; w = 0; };
    for (const t of toks) {
      if (t.nl) { push(); continue; }
      if (t.space) { if (cur.length) { cur.push(t); w += t.width; } continue; }
      if (t.width > maxWidth) {
        const f = this.font(t.bold);
        let piece = "";
        for (const ch of t.text) {
          if (w + f.widthOfTextAtSize(piece + ch, size) > maxWidth && (piece || cur.length)) {
            if (piece) cur.push({ ...t, text: piece, width: f.widthOfTextAtSize(piece, size) });
            push(); piece = ch;
          } else piece += ch;
        }
        if (piece) { const pw = f.widthOfTextAtSize(piece, size); cur.push({ ...t, text: piece, width: pw }); w += pw; }
        continue;
      }
      if (w + t.width > maxWidth && cur.length) push();
      cur.push(t); w += t.width;
    }
    push();
    return lines;
  }

  lineWidth(l: Line): number { return l.reduce((a, t) => a + t.width, 0); }

  drawLine(l: Line, x: number, y: number, size: number, align: "left" | "right" | "center", boxWidth: number, color = INK): void {
    const lw = this.lineWidth(l);
    let cx = align === "left" ? x : align === "right" ? x + boxWidth - lw : x + (boxWidth - lw) / 2;
    for (const t of l) {
      if (!t.space) this.page.drawText(t.text, { x: cx, y, size, font: this.font(t.bold), color });
      cx += t.width;
    }
  }

  /** Writes wrapped runs, moving down the page and starting a new page when needed. Returns nothing; updates this.y. */
  paragraph(runs: Run[], o: { size?: number; x?: number; width?: number; align?: "left" | "right" | "center"; bold?: boolean; after?: number; color?: typeof INK } = {}): void {
    const size = o.size ?? BODY, x = o.x ?? MX, width = o.width ?? W - 2 * MX;
    const lead = size * LEAD;
    const lines = this.wrap(this.tokens(runs, size, o.bold)[0]!, size, width);
    for (const l of lines) {
      this.ensure(lead);
      this.y -= lead;
      this.drawLine(l, x, this.y + size * 0.28, size, o.align ?? "left", width, o.color);
    }
    this.y -= o.after ?? 6;
  }

  measure(runs: Run[], size: number, width: number, bold = false): number {
    return this.wrap(this.tokens(runs, size, bold)[0]!, size, width).length * size * LEAD;
  }
}

async function embed(pdf: PDFDocument, img: PdfImage | null | undefined, what: string, warnings: Set<string>): Promise<PDFImage | null> {
  if (!img) return null;
  try {
    if (img.kind === "png") return await pdf.embedPng(img.bytes);
    if (img.kind === "jpeg") return await pdf.embedJpg(img.bytes);
    warnings.add(`The ${what} is a WebP image, which cannot be placed in a PDF yet. Upload it as PNG or JPEG.`);
  } catch {
    warnings.add(`The ${what} image could not be read, so it was left out.`);
  }
  return null;
}

const fit = (w: number, h: number, maxW: number, maxH: number) => { const k = Math.min(maxW / w, maxH / h, 1); return { w: w * k, h: h * k }; };
const NUMERIC = /^[₹\s\d,.\-+%/]+$/;

export async function renderPdf(input: PdfInput): Promise<PdfResult> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const fb = await fontBytes();
  // Whole fonts, not pdf-lib's subsets: its subsetter drops glyphs from Noto Sans. The files are small (see assets/fonts/README.md).
  const [reg, bold] = [await pdf.embedFont(fb.r, { subset: false }), await pdf.embedFont(fb.b, { subset: false })];
  const accent = hexToRgb(input.brand.color);
  const w = new Writer(pdf, reg, bold, accent, `${input.brand.name} · ${input.title}`);
  const warnings = w.warnings;

  const logo = await embed(pdf, input.logo, "logo", warnings);
  const sigImg = await embed(pdf, input.signature?.image, "signature", warnings);

  // Letterhead on the first page.
  w.newPage();
  const top = w.y;
  let headH = 0;
  const rightW = 230;
  if (logo) {
    const s = fit(logo.width, logo.height, 170, 44);
    w.page.drawImage(logo, { x: MX, y: top - s.h, width: s.w, height: s.h });
    headH = s.h;
  } else {
    w.page.drawText(w.clean(input.brand.name), { x: MX, y: top - 15, size: 15, font: bold, color: INK });
    headH = 18;
  }
  let ry = top;
  const rightLines: Array<{ runs: Run[]; size: number; bold?: boolean }> = [
    ...(logo ? [{ runs: [{ text: input.brand.name, bold: true }], size: 9.5, bold: true }] : []),
    ...(input.brand.address ? [{ runs: [{ text: input.brand.address, bold: false }], size: 8.5 }] : []),
    ...(input.brand.contact ? [{ runs: [{ text: input.brand.contact, bold: false }], size: 8.5 }] : []),
  ];
  for (const r of rightLines) {
    for (const l of w.wrap(w.tokens(r.runs, r.size, r.bold)[0]!, r.size, rightW)) {
      ry -= r.size * 1.4;
      w.drawLine(l, W - MX - rightW, ry + r.size * 0.25, r.size, "right", rightW, r.bold ? INK : GREY);
    }
  }
  headH = Math.max(headH, top - ry);
  w.y = top - headH - 10;
  w.page.drawLine({ start: { x: MX, y: w.y }, end: { x: W - MX, y: w.y }, thickness: 1.4, color: accent });
  w.y -= 22;

  // Title.
  w.paragraph([{ text: input.title, bold: true }], { size: 13, align: "center", after: 14 });

  for (const b of input.blocks) {
    switch (b.type) {
      case "heading": {
        const size = b.level === 1 ? 13 : 11;
        w.ensure(w.measure(b.runs, size, W - 2 * MX, true) + BODY * LEAD * 2 + 10);
        w.y -= 6;
        w.paragraph(b.runs, { size, bold: true, after: 4 });
        break;
      }
      case "para":
        w.paragraph(b.runs, { align: b.align });
        break;
      case "item": {
        const indent = b.marker === "•" ? 14 : 20;
        const lead = BODY * LEAD;
        const lines = w.wrap(w.tokens(b.runs, BODY)[0]!, BODY, W - 2 * MX - indent - 6);
        lines.forEach((l, i) => {
          w.ensure(lead);
          w.y -= lead;
          if (i === 0) w.page.drawText(w.clean(b.marker), { x: MX + 4, y: w.y + BODY * 0.28, size: BODY, font: reg, color: INK });
          w.drawLine(l, MX + indent + 6, w.y + BODY * 0.28, BODY, "left", W - 2 * MX - indent - 6);
        });
        w.y -= 3;
        break;
      }
      case "rule":
        w.ensure(16);
        w.y -= 8;
        w.page.drawLine({ start: { x: MX, y: w.y }, end: { x: W - MX, y: w.y }, thickness: 0.6, color: LINE });
        w.y -= 8;
        break;
      case "pagebreak":
        w.newPage();
        break;
      case "table":
        drawTable(w, b);
        break;
      case "signature": {
        const s = input.signature;
        const imgH = sigImg ? fit(sigImg.width, sigImg.height, 150, 52).h : 40;
        w.ensure(imgH + 4 * BODY * LEAD + 10);
        w.y -= 6;
        if (sigImg) {
          const sz = fit(sigImg.width, sigImg.height, 150, 52);
          w.page.drawImage(sigImg, { x: MX, y: w.y - sz.h, width: sz.w, height: sz.h });
        }
        w.y -= imgH + 4;
        w.paragraph([{ text: s?.name ?? "", bold: true }], { after: 0 });
        if (s?.title) w.paragraph([{ text: s.title, bold: false }], { after: 0 });
        w.paragraph([{ text: input.brand.name, bold: false }], { after: 8 });
        break;
      }
    }
  }

  // Footer and page numbers once the page count is known.
  const n = w.pages.length;
  w.pages.forEach((p, i) => {
    p.drawLine({ start: { x: MX, y: 48 }, end: { x: W - MX, y: 48 }, thickness: 0.5, color: LINE });
    p.drawText(w.clean(input.ref ? `${input.brand.name} · Ref ${input.ref}` : input.brand.name), { x: MX, y: 34, size: 8, font: reg, color: GREY });
    const label = `Page ${i + 1} of ${n}`;
    p.drawText(label, { x: W - MX - reg.widthOfTextAtSize(label, 8), y: 34, size: 8, font: reg, color: GREY });
  });

  // Watermark: the consultancy's name, large, light and diagonal, over every page (under nothing: drawn last, with opacity).
  const mark = input.watermark ? w.clean(input.watermark).replace(/\s+/g, " ").trim() : "";
  if (mark) {
    const size = Math.min(54, Math.max(20, 520 / Math.max(mark.length, 1) * 1.7));
    const tw = bold.widthOfTextAtSize(mark, size);
    const angle = 38 * Math.PI / 180;
    for (const p of w.pages) {
      // Centre the text on the page: start from the centre and move back half its width along the rotated baseline.
      p.drawText(mark, {
        x: W / 2 - (tw / 2) * Math.cos(angle) + (size * 0.35) * Math.sin(angle),
        y: H / 2 - (tw / 2) * Math.sin(angle) - (size * 0.35) * Math.cos(angle),
        size, font: bold, color: accent, opacity: 0.1, rotate: degrees(38),
      });
    }
  }

  pdf.setTitle(w.clean(input.title));
  pdf.setAuthor(w.clean(input.brand.name));
  pdf.setCreator("Banyanroot");
  pdf.setProducer("Banyanroot (pdf-lib)");
  pdf.setCreationDate(input.createdAt);
  pdf.setModificationDate(input.createdAt);
  return { bytes: await pdf.save(), pages: n, warnings: [...warnings] };
}

function drawTable(w: Writer, t: Extract<Block, { type: "table" }>): void {
  const size = 9.5, pad = 5, lead = size * 1.4;
  const all = [...(t.header ? [t.header] : []), ...t.rows];
  const cols = Math.max(...all.map((r) => r.length), 1);
  const full = W - 2 * MX;
  // Column widths follow the longest text in each column, within limits.
  const weight = Array.from({ length: cols }, (_, c) => Math.min(48, Math.max(6, ...all.map((r) => (r[c] ?? []).map((x) => x.text).join("").length))) + 4);
  const sum = weight.reduce((a, b) => a + b, 0);
  const widths = weight.map((x) => (x / sum) * full);

  const rowLines = (row: Run[][], header: boolean) => widths.map((cw, c) => w.wrap(w.tokens(row[c] ?? [], size, header)[0]!, size, cw - 2 * pad));
  const draw = (row: Run[][], header: boolean) => {
    const cells = rowLines(row, header);
    const h = Math.max(...cells.map((l) => l.length), 1) * lead + 2 * pad - 2;
    w.ensure(h + 2);
    const top = w.y;
    let x = MX;
    cells.forEach((lines, c) => {
      const cw = widths[c]!;
      if (header) w.page.drawRectangle({ x, y: top - h, width: cw, height: h, color: HEADBG });
      w.page.drawRectangle({ x, y: top - h, width: cw, height: h, borderColor: LINE, borderWidth: 0.6 });
      const numeric = !header && NUMERIC.test((row[c] ?? []).map((r) => r.text).join("")) && /\d/.test((row[c] ?? []).map((r) => r.text).join(""));
      lines.forEach((l, i) => w.drawLine(l, x + pad, top - pad - (i + 1) * lead + size * 0.7 + 1, size, numeric ? "right" : "left", cw - 2 * pad));
      x += cw;
    });
    w.y = top - h;
  };
  w.y -= 4;
  if (t.header) draw(t.header, true);
  for (const r of t.rows) draw(r, false);
  w.y -= 10;
}
