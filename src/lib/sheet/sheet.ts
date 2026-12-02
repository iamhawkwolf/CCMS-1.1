// T8.1 to T8.5: the profile sheet a client sees. It is built from an ALLOW-LIST of fields, never by copying the profile and
// removing things, so a field added to the profile later cannot leak into a client's view. It has no phone, no email, no
// address, no link and no reference to the original resume. Free text the consultant wrote passes through the same hiding rules,
// and the consultant reviews the result before it is shared.
import { maskContactDetails } from "@/lib/jd/mask";

export interface SheetSource {
  name: string;
  currentCompany: string | null;
  experienceYears: number | null;
  expectedCtc: number | null;
  noticeDays: number | null;
  /** The consultant's pitch and the candidate's reason for change (T8.5). */
  pitch: string | null;
  reasonForChange: string | null;
  skills: string[];
  education: string[];
  employers: string[];
  location: string | null;
}

export interface Sheet {
  /** "Priya Nair", or "P. N." in blind mode. */
  name: string;
  blind: boolean;
  facts: Array<{ label: string; value: string }>;
  skills: string[];
  education: string[];
  employers: string[];
  pitch: string | null;
  reasonForChange: string | null;
}

/** Exactly these keys, in this order. A test pins it: adding a field here is a decision, not an accident. */
export const SHEET_KEYS = ["name", "blind", "facts", "skills", "education", "employers", "pitch", "reasonForChange"] as const;

const URL_RE = /\b(?:https?:\/\/|www\.)\S+/gi;
const BARE_LINK_RE = /\b[\w-]+(?:\.[\w-]+)*\.(?:com|in|net|org|io|co|me|ly)\/\S*/gi;
const SOCIAL_RE = /\b(?:linkedin|github|twitter|facebook|instagram|naukri)\.[a-z]{2,}\S*|(?<![\w.])@[A-Za-z][\w.]{2,}/gi;
const PIN_RE = /\b(?:pin(?:\s?code)?|zip)\s*[:\-]?\s*\d{6}\b/gi;
const ADDRESS_RE = /\b(?:flat|plot|door|house|h\.?\s?no\.?|apartment|apt)\b[^\n.;]{0,60}/gi;

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Take out phone numbers, emails, links, social handles and street addresses, and any of `redact` (names, employers) in blind mode. */
export function cleanText(text: string | null | undefined, redact: string[] = []): string | null {
  if (!text) return null;
  let t = text;
  const { matches } = maskContactDetails(t);
  for (const m of matches) t = t.split(m.original).join("[hidden]");
  t = t.replace(URL_RE, "[link hidden]").replace(BARE_LINK_RE, "[link hidden]").replace(SOCIAL_RE, "[hidden]").replace(PIN_RE, "[address hidden]").replace(ADDRESS_RE, "[address hidden]");
  for (const term of redact.map((r) => r.trim()).filter((r) => r.length >= 3)) t = t.replace(new RegExp(`\\b${escapeRe(term)}\\b`, "gi"), "[withheld]");
  t = t.replace(/[ \t]+/g, " ").trim().slice(0, 1500);
  return t === "" ? null : t;
}

export const initials = (name: string): string =>
  name.split(/\s+/).filter(Boolean).slice(0, 3).map((p) => `${p[0]!.toUpperCase()}.`).join(" ") || "-";

const rupees = (n: number): string => `₹${n.toLocaleString("en-IN")}`;

export function buildSheet(src: SheetSource, opts: { blind: boolean }): Sheet {
  const blind = opts.blind;
  // In blind mode the free text must not give away who or where: the name's parts and every employer are blanked out.
  const redact = blind ? [...src.name.split(/\s+/), ...(src.currentCompany ? [src.currentCompany] : []), ...src.employers] : [];
  const facts: Array<{ label: string; value: string }> = [];
  if (src.experienceYears !== null) facts.push({ label: "Experience", value: `${src.experienceYears} years` });
  if (src.location) facts.push({ label: "Location", value: cleanText(src.location, redact) ?? "-" });
  if (src.currentCompany && !blind) facts.push({ label: "Current employer", value: cleanText(src.currentCompany) ?? "-" });
  if (src.expectedCtc !== null) facts.push({ label: "Expected CTC", value: `${rupees(src.expectedCtc)} a year` });
  if (src.noticeDays !== null) facts.push({ label: "Notice period", value: src.noticeDays === 0 ? "Immediate" : `${src.noticeDays} days` });
  return {
    name: blind ? initials(src.name) : src.name,
    blind,
    facts,
    skills: src.skills.map((s) => cleanText(s, redact)).filter((s): s is string => !!s).slice(0, 30),
    education: src.education.map((s) => cleanText(s, redact)).filter((s): s is string => !!s).slice(0, 8),
    employers: blind ? [] : src.employers.map((s) => cleanText(s)).filter((s): s is string => !!s).slice(0, 10),
    pitch: cleanText(src.pitch, redact),
    reasonForChange: cleanText(src.reasonForChange, redact),
  };
}
