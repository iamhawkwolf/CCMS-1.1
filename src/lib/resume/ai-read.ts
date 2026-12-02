// Reads a whole resume with Claude and returns every detail in a fixed shape. The PDF itself is sent (so two-column pages,
// tables and several pages are read as a person would read them), or the text for Word files. Off unless the same switches
// as scan reading are set (OCR_PROVIDER=claude and ANTHROPIC_API_KEY), because the resume goes to a third party; the caller
// never sends resumes pulled from a client's own storage. Every value is still a suggestion the consultant reviews.
import type { OcrConfig } from "./ocr";

export interface AiResume {
  name: string | null;
  email: string | null;
  phone: string | null;
  location: string | null;
  currentTitle: string | null;
  currentCompany: string | null;
  experienceYears: number | null;
  currentCtc: number | null;
  expectedCtc: number | null;
  noticeDays: number | null;
  summary: string | null;
  skills: string[];
  education: string[];
  /** Earlier employers, names only (the current one is separate). */
  employers: string[];
  /** One entry per job, newest first: "Company: Title (2019 to present)". */
  experience: string[];
  certifications: string[];
}

export type AiReadResult = { ok: true; resume: AiResume } | { ok: false; error: string };

const str = { type: ["string", "null"] } as const;
const num = { type: ["number", "null"] } as const;
const strs = { type: "array", items: { type: "string" } } as const;

export const RESUME_TOOL = {
  name: "record_resume",
  description: "Record every detail found in the resume. Use null (or an empty list) for anything the resume does not state. Never guess.",
  input_schema: {
    type: "object",
    properties: {
      name: { ...str, description: "The candidate's full name." },
      email: str,
      phone: { ...str, description: "Primary mobile number with country code if shown." },
      location: { ...str, description: "Current city (and state) the candidate lives or works in, not the full street address." },
      currentTitle: { ...str, description: "Current or most recent job title." },
      currentCompany: { ...str, description: "Current or most recent employer." },
      experienceYears: { ...num, description: "Total years of work experience, as a number (for example 7.5). Work it out from the job dates if not stated." },
      currentCtc: { ...num, description: "Current annual pay in rupees if stated (12 LPA is 1200000), otherwise null." },
      expectedCtc: { ...num, description: "Expected annual pay in rupees if stated, otherwise null." },
      noticeDays: { ...num, description: "Notice period in days if stated (2 months is 60, immediate is 0), otherwise null." },
      summary: { ...str, description: "Two or three plain sentences on who this candidate is and what they have done. No contact details." },
      skills: { ...strs, description: "Every skill, tool, system and technology named anywhere in the resume, short phrases, no duplicates." },
      education: { ...strs, description: "One line per qualification: degree, institution, year." },
      employers: { ...strs, description: "Names of all earlier employers (not the current one), newest first." },
      experience: { ...strs, description: "One line per job, newest first, including the current one: 'Company: Title (start to end)'." },
      certifications: { ...strs, description: "Certifications, licences and courses." },
    },
    required: ["name", "email", "phone", "location", "currentTitle", "currentCompany", "experienceYears", "currentCtc", "expectedCtc", "noticeDays", "summary", "skills", "education", "employers", "experience", "certifications"],
  },
} as const;

const PROMPT = "Read this entire resume, every page, and record all of its details with the record_resume tool. Copy values as written; do not invent anything that is not on the page.";

const text = (v: unknown, max = 200): string | null => (typeof v === "string" && v.trim() ? v.replace(/\s+/g, " ").trim().slice(0, max) : null);
const number = (v: unknown, max: number): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max ? v : null);
const list = (v: unknown, max: number, len = 160): string[] => {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const x of v) {
    const t = text(x, len);
    if (!t || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t);
    if (out.length === max) break;
  }
  return out;
};

/** Turns the tool's answer into a clean AiResume: right types, bounded lengths, nothing unexpected passed through. */
export function cleanAiResume(raw: unknown): AiResume | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const email = text(r.email, 120)?.toLowerCase() ?? null;
  const phone = typeof r.phone === "string" ? r.phone.replace(/[^\d+]/g, "").slice(0, 16) || null : null;
  return {
    name: text(r.name, 80),
    email: email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : null,
    phone,
    location: text(r.location, 80),
    currentTitle: text(r.currentTitle, 100),
    currentCompany: text(r.currentCompany, 100),
    experienceYears: number(r.experienceYears, 60),
    currentCtc: number(r.currentCtc, 1_000_000_000),
    expectedCtc: number(r.expectedCtc, 1_000_000_000),
    noticeDays: number(r.noticeDays, 365),
    summary: text(r.summary, 600),
    skills: list(r.skills, 60, 50),
    education: list(r.education, 10),
    employers: list(r.employers, 15, 100),
    experience: list(r.experience, 15, 200),
    certifications: list(r.certifications, 15),
  };
}

export const readModel = (env: Record<string, string | undefined> = process.env): string => env.RESUME_MODEL || "claude-sonnet-5-5";

/** One request, with the PDF attached (or the text for Word). Never throws: the caller falls back to the rule-based reader. */
export async function aiReadResume(input: { pdf: Buffer } | { text: string }, cfg: OcrConfig, fetchImpl: typeof fetch = fetch, model = readModel()): Promise<AiReadResult> {
  const content = "pdf" in input
    ? [{ type: "document", source: { type: "base64", media_type: "application/pdf", data: input.pdf.toString("base64") } }, { type: "text", text: PROMPT }]
    : [{ type: "text", text: `${PROMPT}\n\nRESUME TEXT:\n${input.text.slice(0, 60_000)}` }];
  try {
    const res = await fetchImpl(`${cfg.base}/v1/messages`, {
      method: "POST",
      headers: { "x-api-key": cfg.apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model, max_tokens: 4096, tools: [RESUME_TOOL], tool_choice: { type: "tool", name: RESUME_TOOL.name }, messages: [{ role: "user", content }] }),
      signal: AbortSignal.timeout(50_000),
    });
    if (!res.ok) return { ok: false, error: `The resume reader answered ${res.status}.` };
    const json = (await res.json()) as { content?: Array<{ type: string; name?: string; input?: unknown }> };
    const call = (json.content ?? []).find((c) => c.type === "tool_use" && c.name === RESUME_TOOL.name);
    const resume = cleanAiResume(call?.input);
    return resume ? { ok: true, resume } : { ok: false, error: "The resume reader returned nothing usable." };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? `The resume reader could not be reached (${e.name}).` : "The resume reader could not be reached." };
  }
}
