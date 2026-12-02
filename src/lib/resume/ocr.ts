// T7.1: reading scanned resumes (PDFs with pictures of text and no text layer). Off unless OCR_PROVIDER=claude and an API
// key are set, because the page images go to a third party (Anthropic) and that needs a line in the privacy policy.
//
// Rule enforced by the caller (services/resume-intake.ts): resumes pulled from a client's OWN storage are never sent here.

export const OCR_MAX_BYTES = 10 * 1024 * 1024;
/** Text shorter than this from a PDF means it is a scan (or nearly empty). */
export const MIN_TEXT_CHARS = 40;

export interface OcrConfig { apiKey: string; model: string; base: string }

export function ocrConfig(env: Record<string, string | undefined> = process.env): OcrConfig | null {
  if ((env.OCR_PROVIDER ?? "none") !== "claude") return null;
  const apiKey = env.ANTHROPIC_API_KEY;
  if (!apiKey) return null;
  return { apiKey, model: env.OCR_MODEL || "claude-haiku-5-5", base: env.ANTHROPIC_API_BASE || "https://api.anthropic.com" };
}

export const looksScanned = (text: string): boolean => text.replace(/\s+/g, "").length < MIN_TEXT_CHARS;

const PROMPT = "Transcribe all of the text in this resume exactly as written, in reading order, one line per line of the page. Include names, phone numbers, email addresses, companies, dates, skills and education. Do not summarise, correct, translate or add anything. Reply with the transcription only.";

export type OcrResult = { ok: true; text: string } | { ok: false; error: string };

/** One request with the PDF attached. Never throws: the caller falls back to "fill it in by hand". */
export async function ocrPdf(pdf: Buffer, cfg: OcrConfig, fetchImpl: typeof fetch = fetch): Promise<OcrResult> {
  if (pdf.length > OCR_MAX_BYTES) return { ok: false, error: "The file is too large to read as a scan." };
  try {
    const res = await fetchImpl(`${cfg.base}/v1/messages`, {
      method: "POST",
      headers: { "x-api-key": cfg.apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: cfg.model,
        max_tokens: 4096,
        messages: [{ role: "user", content: [{ type: "document", source: { type: "base64", media_type: "application/pdf", data: pdf.toString("base64") } }, { type: "text", text: PROMPT }] }],
      }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) return { ok: false, error: `The scan reader answered ${res.status}.` };
    const json = (await res.json()) as { content?: Array<{ type: string; text?: string }> };
    const text = (json.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n").trim();
    return text ? { ok: true, text } : { ok: false, error: "The scan reader found no text." };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? `The scan reader could not be reached (${e.name}).` : "The scan reader could not be reached." };
  }
}
