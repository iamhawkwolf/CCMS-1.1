// Work history, summary, certifications and languages read from a resume's own text. Rules, not AI: every value is a suggestion
// the consultant reviews. Handles "Title - Company, City   Jan 2020 - Present", "Company | Title | 2016 - 2019", the two-line form
// with the company first ("Company" then "Title  2016 - 2019") and the two-line form with the title first ("Title  Jan 2020 - Present"
// then "Company, City").
import { COMPANY_WORDS, DATE_LINE, ROLE_WORDS, allSectionGroups, allSections, section, tidyName } from "./sections";

export interface Job {
  title: string | null;
  company: string;
  /** As written: "Jun 2026 – Present", "03/2021 - Present", "2017 - 2021". */
  period: string;
  startYear: number;
  endYear: number | null;
  current: boolean;
  /** 1 to 12 when the resume gave a month name. */
  startMonth?: number | null;
  endMonth?: number | null;
}

const MONTH = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
// Groups: 1 start month (a word), 2 start year, 3 end month (a word), 4 end year, 5 "present" and its synonyms. A numeric month ("03/2021") is matched but not captured.
const START = `(?:(${MONTH})\\.?,?\\s*|\\d{1,2}[/.]\\s*)?((?:19|20)\\d{2})`;
const END = `(?:(${MONTH})\\.?,?\\s*|\\d{1,2}[/.]\\s*)?((?:19|20)\\d{2})|(present|current|till date|to date|till now|now|ongoing|date)`;
const RANGE = new RegExp(`${START}\\s*(?:-|–|—|to|till)\\s*(?:${END})`, "i");

const EXP_HEAD = /^(?:(?:work(?:ing)?|professional|employment|career)\s+)?(?:experience|history)\b|^employment\b|^work\s+history\b|^career\s+(?:summary|history|profile)\b/i;
const SUMMARY_HEAD = /^(?:professional\s+|career\s+|executive\s+)?(?:summary|profile|objective)\b|^about(?:\s+me)?\b/i;
const CERT_HEAD = /^certifications?\b|^licen[cs]es?\b|^courses?\b|^training(?:s)?\b/i;
const LANG_HEAD = /^languages?(?:\s+known)?\b/i;

const bullet = /^[\s•·▪●■◦○\-–—*>]/;
const squash = (s: string): string => s.replace(/\s+/g, " ").trim();
const monthNo = (w: string | undefined): number | null => (w ? ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(w.slice(0, 3).toLowerCase()) + 1 || null : null);

function companyOf(parts: string[]): string | null {
  const byWord = parts.find((p) => COMPANY_WORDS.test(p));
  const c = byWord ?? parts.find((p) => !ROLE_WORDS.test(p) && /^[A-Z]/.test(p));
  if (!c) return null;
  // "Nimbus Tech Solutions Pvt Ltd, Bengaluru" -> the company, without the city.
  const name = squash(c.replace(/\([^)]*\)/g, " ").replace(/,\s*[A-Z][\w .]*$/, ""));
  const tidy = tidyName(name);
  return tidy.length >= 2 && tidy.length <= 70 ? tidy : null;
}

function titleOf(parts: string[], company: string | null): string | null {
  const t = parts.find((p) => p !== company && ROLE_WORDS.test(p) && !(company && p.includes(company)));
  return t ? squash(t).slice(0, 80) : null;
}

/** A line that names a place of work and nothing else: "Whitegold Bullion Pvt. Ltd., Bangalore", "Nrupathunga University, Bangalore". */
function looksLikeCompanyLine(l: string | undefined): l is string {
  if (!l || bullet.test(l) || RANGE.test(l) || l.length > 90) return false;
  const t = squash(l.replace(/\([^)]*\)/g, " "));
  if (!/^[A-Z0-9]/.test(t) || t.split(/\s+/).length > 9) return false;
  if (COMPANY_WORDS.test(t)) return true;
  const first = t.split(/,\s+/)[0] ?? t;
  return /,\s*[A-Z]/.test(t) && !ROLE_WORDS.test(first);
}

/** Jobs in the experience section, in the order written (newest first on most resumes). */
export function extractJobs(lines: string[]): Job[] {
  const body = section(lines, EXP_HEAD, 200);
  const jobs: Job[] = [];
  for (let i = 0; i < body.length; i++) {
    const line = body[i]!;
    if (bullet.test(line) || line.length > 170) continue;
    const m = RANGE.exec(line);
    if (!m) continue;
    const startYear = parseInt(m[2]!, 10);
    const word = (m[5] ?? "").toLowerCase();
    const endYear = m[4] ? parseInt(m[4], 10) : null;
    const current = !!word;
    if (endYear !== null && endYear < startYear) continue;
    const rest = squash(line.replace(RANGE, " ").replace(/\(\s*\)/g, " ")).replace(/^[\s|,\-–—]+|[\s|,\-–—]+$/g, "");
    // Also split "Title, Company" and "Company, City" at a comma before a capital, so the company is not mistaken for a city and cut off.
    let parts = rest.split(/\s+[-–—|]\s+|\s*\|\s*|\s+(?:at|@)\s+/i).flatMap((p) => p.split(/,\s+(?=[A-Z])/)).map((p) => p.trim()).filter(Boolean);
    let company = companyOf(parts);
    let title: string | null | undefined;
    const prev = body[i - 1];
    const next = body[i + 1];
    // Title and dates first, company on the line below: "Program Manager  Sep 2025 – May 2026" then "Talisma Corporation Pvt. Ltd., Bangalore".
    if (looksLikeCompanyLine(next) && !looksLikeCompanyLine(prev) && !parts.some((p) => COMPANY_WORDS.test(p))) {
      const below = companyOf(next.split(/\s+[-–—|]\s+|\s*\|\s*/).map((p) => p.trim()).filter(Boolean));
      if (below) {
        company = below;
        title = squash(rest.replace(/\([^)]*\)/g, " ")).slice(0, 80) || null;
      }
    }
    // Two-line form: this line is only the title and dates, the line before it names the company.
    if (title === undefined && (!company || (parts.length === 1 && ROLE_WORDS.test(parts[0]!) && !COMPANY_WORDS.test(parts[0]!)))) {
      if (prev && !bullet.test(prev) && !RANGE.test(prev) && prev.length <= 90) {
        const pp = prev.split(/\s+[-–—|]\s+|\s*\|\s*/).map((p) => p.trim()).filter(Boolean);
        const pc = companyOf(pp);
        if (pc) { company = pc; parts = [...parts, ...pp]; }
      }
    }
    if (!company || DATE_LINE.test(company) && !COMPANY_WORDS.test(company)) continue;
    jobs.push({ title: title === undefined ? titleOf(parts, company) : title, company, period: squash(m[0]), startYear, endYear, current, startMonth: monthNo(m[1]), endMonth: monthNo(m[3]) });
  }
  return jobs;
}

/** Total years of work: the span of the dated jobs with overlaps counted once, to the nearest half year. Months are used when the resume gave them. */
export function yearsFromJobs(jobs: Job[], now = new Date()): number | null {
  if (jobs.length === 0) return null;
  const today = now.getFullYear() + now.getMonth() / 12 + now.getDate() / 31 / 12;
  const ranges = jobs.map((j) => {
    const start = j.startYear + (j.startMonth ? (j.startMonth - 1) / 12 : 0);
    const end = j.current || j.endYear === null ? today : j.endYear + (j.endMonth ? j.endMonth / 12 : 0.5);
    return [start, Math.max(start, end)] as [number, number];
  }).sort((a, b) => a[0] - b[0]);
  let total = 0, [s, e] = ranges[0]!;
  for (const [a, b] of ranges.slice(1)) {
    if (a <= e) e = Math.max(e, b);
    else { total += e - s; s = a; e = b; }
  }
  total += e - s;
  const v = Math.round(total * 2) / 2;
  return v > 0 && v <= 55 ? v : null;
}

/** The summary or profile section as plain sentences, cut at the end of a sentence if it is long. */
export function extractSummary(lines: string[]): string | null {
  const body = section(lines, SUMMARY_HEAD, 10).map((l) => l.replace(/^[\s•·▪●■◦○\-–—*>]+/, "").trim()).filter(Boolean);
  const text = squash(body.join(" "));
  if (text.length < 20) return null;
  if (text.length <= 700) return text;
  const cut = text.slice(0, 700);
  const end = cut.lastIndexOf(". ");
  return end > 200 ? cut.slice(0, end + 1) : cut;
}

export function extractCertifications(lines: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const l of allSections(lines, CERT_HEAD, 15)) {
    const t = squash(l.replace(/^[\s•·▪●■◦○\-–—*>\d.)]+/, ""));
    if (t.length < 3 || t.length > 120 || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t);
    if (out.length === 12) break;
  }
  return out;
}

/** Spoken languages from a "Languages" section or an inline "Languages: English, Hindi" line. A level in brackets stays with its language. */
export function extractLanguages(lines: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const group of allSectionGroups(lines, LANG_HEAD, 6)) {
    const text = group.join(", ").replace(/\(([^)]*)\)/g, (x) => x.replace(/,/g, "\u0001"));
    for (const piece of text.split(/[,;|•·▪●■/]|\s+and\s+/i)) {
      const t = squash(piece.replace(/\u0001/g, ",").replace(/^[\s\-–—*>\d.)]+/, ""));
      if (t.length < 3 || t.length > 40 || t.split(/\s+/).length > 4 || !/^[A-Za-z]/.test(t) || seen.has(t.toLowerCase())) continue;
      seen.add(t.toLowerCase());
      out.push(t);
      if (out.length === 10) return out;
    }
  }
  return out;
}

const CITIES = ["Bengaluru", "Bangalore", "Mumbai", "Delhi", "New Delhi", "Gurugram", "Gurgaon", "Noida", "Hyderabad", "Chennai", "Pune", "Kolkata", "Ahmedabad", "Mysuru", "Mysore", "Coimbatore", "Kochi", "Cochin", "Thiruvananthapuram", "Jaipur", "Lucknow", "Chandigarh", "Indore", "Nagpur", "Surat", "Vadodara", "Visakhapatnam", "Bhubaneswar", "Mangaluru", "Mangalore", "Hubballi", "Belagavi", "Madurai", "Vijayawada", "Patna", "Bhopal", "Nashik", "Rajkot", "Goa", "Dubai", "Singapore"];
const CITY_RE = new RegExp(`\\b(${CITIES.join("|")})\\b`, "i");

/** A "Location:" line is read elsewhere. This looks in the address line and the top of the page for a known city. */
export function guessCity(lines: string[]): string | null {
  const addr = lines.find((l) => /^(?:address|permanent address|current address|residence)\s*[:\-]/i.test(l));
  const fromAddr = addr ? CITY_RE.exec(addr)?.[1] : null;
  const top = fromAddr ?? lines.slice(0, 8).map((l) => CITY_RE.exec(l)?.[1]).find(Boolean) ?? null;
  return top ? top.replace(/^bangalore$/i, "Bengaluru").split(" ").map((w) => w[0]!.toUpperCase() + w.slice(1).toLowerCase()).join(" ") : null;
}
