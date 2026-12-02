// Rules-based resume reader. Pure text in, guessed fields out; nothing leaves the server.
// Every value is a suggestion: the consultant reviews and corrects it before submitting.
import { maskContactDetails } from "@/lib/jd/mask";
import { extractEducation, extractEmployers, extractSkills } from "./sections";
import { extractCertifications, extractJobs, extractLanguages, extractSummary, guessCity, yearsFromJobs } from "./history";

/** Bump when the rules change, so a stored reading can be told from a newer one (and corrections say which reader made them). */
export const READER_VERSION = 5;

export interface ParsedResume {
  name: string | null;
  email: string | null;
  phone: string | null;
  currentCompany: string | null;
  experienceYears: number | null;
  currentCtc: number | null;
  expectedCtc: number | null;
  noticeDays: number | null;
}

const NOT_A_NAME = /resume|curriculum|vitae|\bcv\b|profile|summary|objective|email|e-mail|phone|mobile|contact|address|linkedin|github|http|@|\d/i;

function guessName(lines: string[]): string | null {
  for (const line of lines.slice(0, 10)) {
    const t = line.replace(/^(name\s*[:-]\s*)/i, "").trim();
    if (!t || NOT_A_NAME.test(t)) continue;
    const words = t.split(/\s+/);
    if (words.length < 2 || words.length > 4) continue;
    if (!words.every((w) => /^[A-Za-z.'-]{1,25}$/.test(w))) continue;
    // Title-case ALL-CAPS names ("PRIYA SHARMA" -> "Priya Sharma").
    return t === t.toUpperCase() ? words.map((w) => w[0]! + w.slice(1).toLowerCase()).join(" ") : t;
  }
  return null;
}

/** "12 LPA", "12.5 lakhs", "1200000", "12,00,000" -> rupees per year. */
export function parseCtc(raw: string): number | null {
  const s = raw.replace(/[₹,]|rs\.?|inr/gi, "").trim().toLowerCase();
  const lakh = s.match(/^(\d+(?:\.\d+)?)\s*(?:lpa|lakhs?|lacs?|l)\b/);
  if (lakh) return Math.round(parseFloat(lakh[1]!) * 100000);
  const plain = s.match(/^(\d{5,9})\b/);
  return plain ? parseInt(plain[1]!, 10) : null;
}

/**
 * The text after a label on the same line. With `needSeparator` the label must be followed by a colon or dash, so the word "city" in
 * "traffic systems for state and city governments" is not mistaken for a "City:" field.
 */
function labelled(text: string, label: RegExp, needSeparator = false): string | null {
  const sep = needSeparator ? "[ \\t]*[:\\-–][ \\t]*" : "[ \\t]*[:\\-–]?[ \\t]*";
  const m = text.match(new RegExp(`(?:${label.source})${sep}([^\\n]{1,60})`, "i"));
  return m ? m[1]!.trim() : null;
}

function guessExperience(text: string): number | null {
  const near = text.match(/(\d{1,2}(?:\.\d)?)\s*\+?\s*(?:years?|yrs?)\b[^\n]{0,30}experience/i) ?? text.match(/experience[^\n]{0,20}?(\d{1,2}(?:\.\d)?)\s*\+?\s*(?:years?|yrs?)\b/i)
    // "Program Manager with 6+ years delivering ...": a plus sign after the number is how a summary states total experience.
    ?? text.split("\n").slice(0, 25).join("\n").match(/\b(\d{1,2})\+\s*(?:years?|yrs?)\b/i);
  const v = near ? parseFloat(near[1]!) : NaN;
  return Number.isFinite(v) && v <= 60 ? v : null;
}

function guessNotice(text: string): number | null {
  if (/notice period[^\n]{0,20}(immediate|nil|none)|immediate(ly)? (joiner|available)/i.test(text)) return 0;
  const m = text.match(/notice(?:\s+period)?\s*[:\-–]?\s*(\d{1,3})\s*(days?|months?|weeks?)/i);
  if (!m) return null;
  const n = parseInt(m[1]!, 10);
  const unit = m[2]!.toLowerCase();
  return unit.startsWith("month") ? n * 30 : unit.startsWith("week") ? n * 7 : n;
}

function guessCompany(text: string): { value: string | null; sure: boolean } {
  const labelledCo = labelled(text, /current(?:ly)? (?:company|employer|organi[sz]ation)|presently (?:working )?(?:at|with)|currently working (?:at|with)/);
  if (labelledCo) return { value: labelledCo.replace(/[.,;|].*$/, "").trim() || null, sure: true };
  const at = text.match(/\b(?:working|employed)\s+(?:as [^\n]{2,40}? )?(?:at|with)\s+([A-Z][^\n,.;|]{1,40})/);
  return { value: at ? at[1]!.trim() : null, sure: false };
}

export type ParsedField = keyof ParsedResume;

export interface ReadResume {
  fields: ParsedResume;
  /** Fields that have a value but were a weak guess: show them marked "check this". */
  unsure: ParsedField[];
  /** From a "Location:" or "Current location:" line, when there is one. */
  location: string | null;
  /** Current or most recent job title, a short summary, one line per job and certifications, for the consultant to read. */
  currentTitle: string | null;
  summary: string | null;
  experience: string[];
  certifications: string[];
  /** Spoken languages, from the "Languages" section. */
  languages: string[];
  skills: string[];
  education: string[];
  employers: string[];
  readerVersion: number;
}

const squash = (s: string): string => s.replace(/\s+/g, " ").trim().toLowerCase();

/** A name is trusted when it is the first line of the resume, or follows a "Name:" label. Otherwise it was picked from the top of the page. */
function nameIsSure(name: string, firstLine: string | undefined, text: string): boolean {
  if (firstLine && squash(firstLine) === squash(name)) return true;
  return text.split("\n").some((l) => {
    const m = /^\s*name\s*[:-]\s*(.+)$/i.exec(l);
    return !!m && squash(m[1]!) === squash(name);
  });
}

/** How many different values: phone numbers compare by digits, emails by lowercase text. */
const distinct = (xs: string[]): number => new Set(xs.map((x) => x.replace(/\D/g, "") || x.toLowerCase())).size;

export function readResume(text: string): ReadResume {
  const clean = text.replace(/\r/g, "").replace(/[ \t]+/g, " ");
  const lines = clean.split("\n").map((l) => l.trim()).filter(Boolean);
  const { matches } = maskContactDetails(clean);
  const emails = matches.filter((m) => m.kind === "email").map((m) => m.original);
  const phones = matches.filter((m) => m.kind === "phone").map((m) => m.original);

  const cur = labelled(clean, /current ctc|current salary|present ctc|ctc/);
  const exp = labelled(clean, /expected ctc|expected salary|expectation/);
  const guessed = guessCompany(clean);
  const jobs = extractJobs(lines);
  // The employer: a labelled one, else the job marked "present", else the newest job listed (marked "check this").
  const nowJob = jobs.find((j) => j.current);
  const company = guessed.value ? guessed : nowJob ? { value: nowJob.company, sure: true } : jobs[0] ? { value: jobs[0].company, sure: false } : guessed;
  const name = guessName(lines);
  const statedYears = guessExperience(clean);
  const workedYears = statedYears === null ? yearsFromJobs(jobs) : null;

  const fields: ParsedResume = {
    name,
    email: emails[0] ? emails[0].toLowerCase() : null,
    phone: phones[0] ? phones[0].replace(/[^\d+]/g, "") : null,
    currentCompany: company.value,
    experienceYears: statedYears ?? workedYears,
    currentCtc: cur ? parseCtc(cur) : null,
    expectedCtc: exp ? parseCtc(exp) : null,
    noticeDays: guessNotice(clean),
  };

  const unsure: ParsedField[] = [];
  if (name && !nameIsSure(name, lines[0], clean)) unsure.push("name");
  if (fields.email && distinct(emails) > 1) unsure.push("email");
  if (fields.phone && distinct(phones) > 1) unsure.push("phone");
  if (fields.currentCompany && !company.sure) unsure.push("currentCompany");
  if (fields.experienceYears !== null && fields.experienceYears > 40) unsure.push("experienceYears");

  const loc = labelled(clean, /(?:current |present |preferred )?location|current city|city/, true);
  if (workedYears !== null) unsure.push("experienceYears"); // worked out from the job dates, not stated
  const labelledLoc = loc ? loc.replace(/\s*[|;].*$/, "").replace(/[.,]+$/, "").slice(0, 60) || null : null;
  const location = labelledLoc ?? guessCity(lines);
  // Earlier employers come from the dated jobs when there are any (reliable), else from lines that look like an employer.
  const curCo = fields.currentCompany?.toLowerCase();
  const fromJobs = [...new Set(jobs.map((j) => j.company))].filter((e) => !curCo || !(e.toLowerCase().includes(curCo) || curCo.includes(e.toLowerCase())));
  const employers = jobs.length > 0 ? fromJobs.slice(0, 10) : extractEmployers(lines, fields.currentCompany);
  return { fields, unsure, location, currentTitle: (nowJob ?? jobs[0])?.title ?? null, summary: extractSummary(lines), experience: jobs.map((j) => `${j.company}: ${j.title ?? "role"} (${j.period})`), certifications: extractCertifications(lines), languages: extractLanguages(lines), skills: extractSkills(lines), education: extractEducation(lines), employers, readerVersion: READER_VERSION };
}

export function parseResume(text: string): ParsedResume {
  return readResume(text).fields;
}
