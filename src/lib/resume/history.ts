// Work history, summary and certifications read from a resume's own text. Rules, not AI: every value is a suggestion the
// consultant reviews. Handles "Title - Company, City   Jan 2020 - Present", "Company | Title | 2016 - 2019" and the
// two-line form (company on one line, "Title  2016 - 2019" on the next).
import { COMPANY_WORDS, DATE_LINE, ROLE_WORDS, allSections, section } from "./sections";

export interface Job { title: string | null; company: string; period: string; startYear: number; endYear: number | null; current: boolean }

const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const START = `(?:${MONTH}\\.?,?\\s*|\\d{1,2}[/.]\\s*)?((?:19|20)\\d{2})`;
const END = `(?:${MONTH}\\.?,?\\s*|\\d{1,2}[/.]\\s*)?((?:19|20)\\d{2})|(present|current|till date|to date|till now|now|ongoing|date)`;
const RANGE = new RegExp(`${START}\\s*(?:-|–|—|to|till)\\s*(?:${END})`, "i");

const EXP_HEAD = /^(?:(?:work(?:ing)?|professional|employment|career)\s+)?(?:experience|history)\b|^employment\b|^work\s+history\b|^career\s+(?:summary|history|profile)\b/i;
const SUMMARY_HEAD = /^(?:professional\s+|career\s+|executive\s+)?(?:summary|profile|objective)\b|^about(?:\s+me)?\b/i;
const CERT_HEAD = /^certifications?\b|^licen[cs]es?\b|^courses?\b|^training(?:s)?\b/i;

const bullet = /^[\s•·▪●■◦○\-–—*>]/;
const squash = (s: string): string => s.replace(/\s+/g, " ").trim();

function companyOf(parts: string[]): string | null {
  const byWord = parts.find((p) => COMPANY_WORDS.test(p));
  const c = byWord ?? parts.find((p) => !ROLE_WORDS.test(p) && /^[A-Z]/.test(p));
  if (!c) return null;
  // "Nimbus Tech Solutions Pvt Ltd, Bengaluru" -> the company, without the city.
  const name = squash(c.replace(/,\s*[A-Z][\w .]*$/, ""));
  return name.length >= 2 && name.length <= 70 ? name.replace(/[.,;:]+$/, "") : null;
}

function titleOf(parts: string[], company: string | null): string | null {
  const t = parts.find((p) => p !== company && ROLE_WORDS.test(p) && !(company && p.includes(company)));
  return t ? squash(t).slice(0, 80) : null;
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
    const startYear = parseInt(m[1]!, 10);
    const word = (m[3] ?? "").toLowerCase();
    const endYear = m[2] ? parseInt(m[2], 10) : null;
    const current = !!word;
    if (endYear !== null && endYear < startYear) continue;
    const rest = squash(line.replace(RANGE, " ").replace(/[()]/g, " ")).replace(/^[\s|,\-–—]+|[\s|,\-–—]+$/g, "");
    // Also split "Title, Company" and "Company, City" at a comma before a capital, so the company is not mistaken for a city and cut off.
    let parts = rest.split(/\s+[-–—|]\s+|\s*\|\s*|\s+(?:at|@)\s+/i).flatMap((p) => p.split(/,\s+(?=[A-Z])/)).map((p) => p.trim()).filter(Boolean);
    let company = companyOf(parts);
    // Two-line form: this line is only the title and dates, the line before it names the company.
    if (!company || (parts.length === 1 && ROLE_WORDS.test(parts[0]!) && !COMPANY_WORDS.test(parts[0]!))) {
      const prev = body[i - 1];
      if (prev && !bullet.test(prev) && !RANGE.test(prev) && prev.length <= 90) {
        const pp = prev.split(/\s+[-–—|]\s+|\s*\|\s*/).map((p) => p.trim()).filter(Boolean);
        const pc = companyOf(pp);
        if (pc) { company = pc; parts = [...parts, ...pp]; }
      }
    }
    if (!company || DATE_LINE.test(company) && !COMPANY_WORDS.test(company)) continue;
    jobs.push({ title: titleOf(parts, company), company, period: squash(m[0]), startYear, endYear, current });
  }
  return jobs;
}

/** Total years of work: the span of the dated jobs with overlaps counted once, to the nearest half year. */
export function yearsFromJobs(jobs: Job[], now = new Date()): number | null {
  if (jobs.length === 0) return null;
  const thisYear = now.getFullYear();
  const ranges = jobs.map((j) => [j.startYear, j.current || j.endYear === null ? thisYear + (now.getMonth() + 1) / 12 : j.endYear + 0.5] as [number, number]).sort((a, b) => a[0] - b[0]);
  let total = 0, [s, e] = ranges[0]!;
  for (const [a, b] of ranges.slice(1)) {
    if (a <= e) e = Math.max(e, b);
    else { total += e - s; s = a; e = b; }
  }
  total += e - s;
  const v = Math.round(total * 2) / 2;
  return v > 0 && v <= 55 ? v : null;
}

/** The first few lines of the summary or profile section, as plain sentences. */
export function extractSummary(lines: string[]): string | null {
  const body = section(lines, SUMMARY_HEAD, 6).map((l) => l.replace(/^[\s•·▪●■◦○\-–—*>]+/, "").trim()).filter(Boolean);
  const text = squash(body.join(" "));
  return text.length >= 20 ? text.slice(0, 500) : null;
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

const CITIES = ["Bengaluru", "Bangalore", "Mumbai", "Delhi", "New Delhi", "Gurugram", "Gurgaon", "Noida", "Hyderabad", "Chennai", "Pune", "Kolkata", "Ahmedabad", "Mysuru", "Mysore", "Coimbatore", "Kochi", "Cochin", "Thiruvananthapuram", "Jaipur", "Lucknow", "Chandigarh", "Indore", "Nagpur", "Surat", "Vadodara", "Visakhapatnam", "Bhubaneswar", "Mangaluru", "Mangalore", "Hubballi", "Belagavi", "Madurai", "Vijayawada", "Patna", "Bhopal", "Nashik", "Rajkot", "Goa", "Dubai", "Singapore"];
const CITY_RE = new RegExp(`\\b(${CITIES.join("|")})\\b`, "i");

/** A "Location:" line is read elsewhere. This looks in the address line and the top of the page for a known city. */
export function guessCity(lines: string[]): string | null {
  const addr = lines.find((l) => /^(?:address|permanent address|current address|residence)\s*[:\-]/i.test(l));
  const fromAddr = addr ? CITY_RE.exec(addr)?.[1] : null;
  const top = fromAddr ?? lines.slice(0, 8).map((l) => CITY_RE.exec(l)?.[1]).find(Boolean) ?? null;
  return top ? top.replace(/^bangalore$/i, "Bengaluru").split(" ").map((w) => w[0]!.toUpperCase() + w.slice(1).toLowerCase()).join(" ") : null;
}
