// T7.6: skills, education and previous employers, read from the resume's own headings. Rules, not AI, and every value is a
// suggestion the consultant reviews. A resume with no recognisable headings simply yields nothing.

const HEADINGS = /^(?:(?:key|technical|core|professional|it)\s+)?skills?(?:\s+(?:set|summary|profile))?|^areas? of expertise|^competenc(?:y|ies)|^(?:work(?:ing)?\s+|professional\s+|employment\s+|career\s+)?(?:experience|history)|^employment(?:\s+(?:history|details|record))?|^work\s+history|^career\s+(?:summary|history|profile)|^educat(?:ion|ional)(?:\s+(?:qualifications?|details|background))?|^academics?(?:\s+(?:details|record|qualifications?))?|^qualifications?|^projects?|^certifications?|^achievements?|^awards?|^languages?|^personal\s+(?:details|information|profile)|^declaration|^references?|^(?:professional\s+)?summary|^objective|^profile|^contact|^interests|^hobbies|^strengths|^responsibilities|^training|^internships?/i;

const SKILLS_HEAD = /^(?:(?:key|technical|core|professional|it)\s+)?skills?(?:\s+(?:set|summary|profile))?\b|^areas? of expertise\b|^competenc(?:y|ies)\b/i;
const EDU_HEAD = /^educat(?:ion|ional)\b|^academics?\b|^qualifications?\b/i;
const EXP_HEAD = /^(?:(?:work(?:ing)?|professional|employment|career)\s+)?(?:experience|history)\b|^employment\b|^work\s+history\b|^career\s+(?:summary|history|profile)\b/i;

const clean = (l: string): string => l.replace(/^[\s•·▪●■◦○\-–—*>#\d.)]+/, "").trim();
const isHeading = (line: string): boolean => {
  const t = line.replace(/[:\s]+$/, "").trim();
  return t.length > 0 && t.length <= 40 && HEADINGS.test(t) && t.split(/\s+/).length <= 5;
};

/** The lines under the first heading that matches `head`, up to the next heading. An inline "Skills: a, b" counts as one line. */
function section(lines: string[], head: RegExp, maxLines = 40): string[] {
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const m = /^([^:]{2,40}):\s*(.+)$/.exec(line);
    if (m && head.test(m[1]!.trim())) out.push(m[2]!);
    else if (head.test(line.replace(/[:\s]+$/, "").trim()) && isHeading(line)) {
      for (let j = i + 1; j < lines.length && out.length < maxLines; j++) {
        if (isHeading(lines[j]!)) break;
        out.push(lines[j]!);
      }
    } else continue;
    if (out.length) break;
  }
  return out;
}

const uniq = (items: string[], max: number): string[] => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const i of items) {
    const k = i.toLowerCase();
    if (!i || seen.has(k)) continue;
    seen.add(k);
    out.push(i);
    if (out.length === max) break;
  }
  return out;
};

export function extractSkills(lines: string[]): string[] {
  const items = section(lines, SKILLS_HEAD)
    .flatMap((l) => l.split(/[,;|•·▪●■\t]|\s{2,}/))
    .map((s) => clean(s.replace(/^[^:]{2,25}:\s*/, "")))
    .filter((s) => s.length >= 2 && s.length <= 40 && s.split(/\s+/).length <= 5 && !/[@]|https?:/i.test(s));
  return uniq(items, 30);
}

const DEGREE = /\b(?:B\.?\s?Com|M\.?\s?Com|B\.?\s?Tech|M\.?\s?Tech|B\.?E\.|M\.?E\.|MBA|PGDM|BBA|BCA|MCA|B\.?\s?Sc|M\.?\s?Sc|ICWA|CMA|LLB|LLM|Ph\.?D|Diploma|Chartered Accountant|Company Secretary|Higher Secondary|(?:Bachelor|Master)s?(?:'s)? (?:of|in) [A-Za-z ]{3,30})\b\.?/g;

export function extractEducation(lines: string[]): string[] {
  const fromSection = section(lines, EDU_HEAD, 12).map(clean).filter((l) => l.length >= 3 && l.length <= 110);
  if (fromSection.length) return uniq(fromSection, 8);
  const found: string[] = [];
  for (const l of lines) for (const m of l.matchAll(DEGREE)) found.push(m[0].replace(/\s+/g, " ").trim());
  return uniq(found, 6);
}

const COMPANY_WORDS = /\b(?:ltd|limited|pvt|private|llp|inc|corp|corporation|services|solutions|technologies|industries|enterprises|bank|group|co|company|consultants|consulting|labs|mills|textiles|exports|traders|logistics|systems|associates|foods|pharma|motors|works)\b\.?/i;
const ROLE_WORDS = /\b(?:accountant|executive|manager|engineer|analyst|officer|supervisor|assistant|head|lead|director|associate|specialist|chemist|developer|consultant|coordinator|administrator|clerk|intern|trainee|president|senior|junior|sr|jr)\b/i;
const DATE_LINE = /(?:19|20)\d{2}|\b(?:present|till date|to date|current)\b/i;

/** "Prime Payroll Services, Bengaluru - Payroll Executive (Jan 2019 - Present)" -> "Prime Payroll Services". */
function employerOf(line: string): string | null {
  if (!DATE_LINE.test(line) && !COMPANY_WORDS.test(line)) return null;
  const parts = clean(line).replace(/\(.*$/, "").split(/\s*[|–—]\s*|\s+-\s+|,\s+(?=[A-Z])/).map((p) => p.trim()).filter(Boolean);
  const cand = parts.find((p) => COMPANY_WORDS.test(p)) ?? parts.find((p) => !ROLE_WORDS.test(p) && !DATE_LINE.test(p) && /^[A-Z]/.test(p));
  const name = cand?.replace(/\s+/g, " ").replace(/[.,;:]+$/, "");
  return name && name.length >= 3 && name.length <= 60 && !/^(?:responsibilit|duties|worked|key|role)/i.test(name) ? name : null;
}

/** Companies named in the experience section, newest listed first as written, without the current employer. */
export function extractEmployers(lines: string[], current: string | null): string[] {
  const out = section(lines, EXP_HEAD, 60).filter((l) => l.length <= 160).map(employerOf).filter((x): x is string => !!x);
  const cur = current?.toLowerCase();
  return uniq(out, 10).filter((e) => !cur || !(e.toLowerCase().includes(cur) || cur.includes(e.toLowerCase())));
}

/** One entry per line, as typed in a text box: trimmed, no repeats, bounded. (Education lines contain commas, so they are not split on them.) */
export function parseLines(input: string, max: number, maxLen = 120): string[] {
  return uniq(input.split(/\r?\n/).map((l) => l.trim().replace(/\s+/g, " ").slice(0, maxLen)).filter(Boolean), max);
}
