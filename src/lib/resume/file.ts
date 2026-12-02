// File checks and text extraction for uploaded resumes.
// Browsers upload straight to storage (T7.3), so the cap is no longer Vercel's 4.5 MB request limit.
export const MAX_RESUME_BYTES = 10 * 1024 * 1024;

export type ResumeKind = "pdf" | "docx";

/** Identify the file by its first bytes, never by the name or the browser-reported type. */
export function detectKind(buf: Uint8Array): ResumeKind | null {
  const head = (n: number) => Array.from(buf.slice(0, n));
  const isPdf = head(5).join() === [0x25, 0x50, 0x44, 0x46, 0x2d].join(); // %PDF-
  if (isPdf) return "pdf";
  const isZip = buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;
  if (isZip && Buffer.from(buf).includes("word/")) return "docx";
  return null;
}

export const MIME: Record<ResumeKind, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

export async function extractText(buf: Buffer, kind: ResumeKind): Promise<string> {
  if (kind === "pdf") {
    const { extractText: pdfText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(buf));
    const { text } = await pdfText(pdf, { mergePages: true });
    return text;
  }
  const mammoth = await import("mammoth");
  const { value } = await mammoth.extractRawText({ buffer: buf });
  return value;
}

/** A link that is safe to put in an href: web addresses only. A "javascript:" or "data:" link would run in whoever clicks it. */
export const isWebUrl = (u: string | null | undefined): u is string => !!u && /^https?:\/\/[^\s]+$/i.test(u);
