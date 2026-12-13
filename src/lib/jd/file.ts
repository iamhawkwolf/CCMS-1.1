// Reading a job description from an uploaded PDF or Word file. The kind is decided from the file's first bytes, never its name.
import { detectKind, extractText } from "@/lib/resume/file";

/** Kept under the 5 MB the app accepts for a form submission. */
export const MAX_JD_BYTES = 4 * 1024 * 1024;

export type JdFileResult = { ok: true; text: string } | { ok: false; error: string };

/** Turns an uploaded file into plain JD text, or says in plain words why it could not. */
export async function readJdFile(buf: Buffer, name = ""): Promise<JdFileResult> {
  if (buf.length === 0) return { ok: false, error: "That file is empty." };
  if (buf.length > MAX_JD_BYTES) return { ok: false, error: `That file is over ${MAX_JD_BYTES / 1024 / 1024} MB. Send a smaller one, or paste the text.` };
  const kind = detectKind(buf);
  if (!kind) {
    const old = /\.doc$/i.test(name) ? " Old .doc files are not supported: save it as .docx or PDF." : "";
    return { ok: false, error: `Only PDF and Word (.docx) files can be read.${old}` };
  }
  let text = "";
  try { text = await extractText(buf, kind); } catch { return { ok: false, error: "Could not read that file. It may be damaged or password-protected. Paste the text instead." }; }
  text = text.replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (text.length < 20) return { ok: false, error: "No readable text found. A scanned picture of a page cannot be read here: paste the text instead." };
  return { ok: true, text };
}
