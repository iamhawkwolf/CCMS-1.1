// T7.6: skills, education and previous employers, read from the resume's own headings. Rules, not AI, and every value is a
// suggestion the consultant reviews. A resume with no recognisable headings simply yields nothing.

const HEADINGS = /^core\s+competenc(?:y|ies)|^(?:tools|technologies|technical\s+(?:proficiency|expertise|competenc(?:y|ies)))|^about(?:\s+me)?|^(?:(?:key|technical|core|professional|it)\s+)?skills?(?:\s+(?:set|summary|profile))?|^areas? of expertise|^competenc(?:y|ies)|^(?:work(?:ing)?\s+|professional\s+|employment\s+|career\s+)?(?:experience|history)|^employment(?:\s+(?:history|details|record))?|^work\s+history|^career\s+(?:summary|history|profile)|^educat(?:ion|ional)(?:\s+(?:qualifications?|details|background))?|^academics?(?:\s+(?:details|record|qualifications?))?|^qualifications?|^projects?|^certifications?|^achievements?|^awards?|^languages?|^personal\s+(?:details|information|profile)|^declaration|^references?|^(?:professional\s+)?summary|^objective|^profile|^contact|^interests|^hobbies|^strengths|^responsibilities|^training|^internships?/i;

const SKILLS_HEAD = /^core\s+competenc(?:y|ies)\b|^(?:tools|technologies|technical\s+(?:proficiency|expertise|competenc(?:y|ies)))\b|^(?:(?:key|technical|core|professional|it)\s+)?skills?(?:\s+(?:set|summary|profile))?\b|^areas? of expertise\b|^competenc(?:y|ies)\b/i;
const EDU_HEAD = /^educat(?:ion|ional)\b|^academics?\b|^qualifications?\b/i;
const EXP_HEAD = /^(?:(?:work(?:ing)?|professional|employment|career)\s+)?(?:experience|history)\b|^employment\b|^work\s+history\b|^career\s+(?:summary|history|profile)\b/i;

const clean = (l: string): string => l.replace(/^[\s•·▪●■◦○\-–—*>#\d.)]+/, "").trim();
/** A line on its own in capitals ("PERSONAL DETAILS") is a heading even if it is not one we know, so a section does not run into the next. */
const CAPS_HEADING = /^[A-Z][A-Z &/,'-]{3,38}$/;
export const isHeading = (line: string): boolean => {
  const t = line.replace(/[:\s]+$/, "").trim();
  // A line that wraps from the one above ("award and compliance follow-through.") starts in lower case or ends like a sentence: it is not a heading.
  return t.length > 0 && t.length <= 40 && t.split(/\s+/).length <= 5 && /^[A-Z0-9]/.test(t) && !/[.,;]$/.test(t) && (HEADINGS.test(t) || CAPS_HEADING.test(t));
};

/** The lines under the first heading that matches `head`, up to the next heading. An inline "Skills: a, b" counts as one line. */
export function section(lines: string[], head: RegExp, maxLines = 40): string[] {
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

/** Every section whose heading matches, not only the first, one list of lines per section: skills are often split over "Core competencies" and "Technical skills". */
export function allSectionGroups(lines: string[], head: RegExp, maxLines = 40): string[][] {
  const groups: string[][] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const m = /^([^:]{2,40}):\s*(.+)$/.exec(line);
    if (m && head.test(m[1]!.trim())) { groups.push([m[2]!]); continue; }
    if (head.test(line.replace(/[:\s]+$/, "").trim()) && isHeading(line)) {
      const group: string[] = [];
      let n = 0;
      for (let j = i + 1; j < lines.length && n < maxLines; j++, n++) {
        if (isHeading(lines[j]!)) break;
        group.push(lines[j]!);
        i = j;
      }
      groups.push(group);
    }
  }
  return groups;
}

export function allSections(lines: string[], head: RegExp, maxLines = 40): string[] {
  return allSectionGroups(lines, head, maxLines).flat();
}

/** Splits on commas and bullets but not on commas inside brackets: "Statutory Compliance (PF, ESI, PT)" stays one skill. */
const splitSkills = (l: string): string[] => l.replace(/\(([^)]*)\)/g, (m) => m.replace(/[,;]/g, "\u0001")).split(/[,;|•·▪●■\t]|\s{2,}/).map((x) => x.replace(/\u0001\s*/g, ", "));

const BULLET_START = /^[\s•·▪●■◦○\-–—*>]/;
const count = (s: string, ch: string): number => s.split(ch).length - 1;
/** A line that stops in the middle of something (open bracket, trailing comma or "&") carries on in the next one. */
function joinWrapped(lines: string[]): string[] {
  const out: string[] = [];
  for (const l of lines) {
    const last = out[out.length - 1];
    if (last !== undefined && (count(last, "(") > count(last, ")") || /[,&/]\s*$|\band\s*$/i.test(last))) out[out.length - 1] = `${last} ${l}`;
    else out.push(l);
  }
  return out;
}
/** A line of personal or pay facts that sits right under the skills ("Current CTC: 6,80,000 | Notice period: 30 days") is not a skill list. */
const PERSONAL_FACTS = /\b(?:current|expected)\s+ctc\b|\bnotice\s+period\b|\bdate\s+of\s+birth\b|^\s*(?:dob|ctc|salary|e?-?mail|phone|mobile|contact|address)\s*[:\-]/i;
/** What is left when a number or a unit of time was cut out of such a line. */
const NOT_A_SKILL = /^[\d.,\s]+$|^(?:\d[\d.,]*\s*)?(?:days?|months?|years?|yrs?|lpa|lakhs?)$/i;
const LABELLED = /^[A-Za-z][A-Za-z &/]{1,24}:\s/;

/**
 * Skills from every skills section. A list that simply runs on and wraps ("A | B | C | D" over three lines) is joined first, so a
 * skill that the line break cut in two is read whole. Bulleted or "Category: a, b" lines stay one line each.
 */
export function extractSkills(lines: string[]): string[] {
  const items: string[] = [];
  for (const group of allSectionGroups(lines, SKILLS_HEAD)) {
    const kept = group.filter((l) => !/^(?:languages?|hobbies|interests)\s*[:\-]/i.test(l) && !PERSONAL_FACTS.test(l));
    const plain = kept.length > 0 && kept.every((l) => !BULLET_START.test(l) && !LABELLED.test(l));
    // "A | B | C" lists wrap anywhere, so the whole section is one run of text. Other lists wrap only after a comma, "&" or an open bracket.
    const piped = plain && kept.some((l) => l.includes("|"));
    const texts = piped ? [kept.join(" ")] : plain ? joinWrapped(kept) : kept;
    for (const t of texts) {
      for (const p of piped ? t.split("|") : splitSkills(t)) items.push(clean(p.replace(/^[^:]{2,25}:\s*/, "").replace(/\s+/g, " ")));
    }
  }
  const ok = items.filter((s) => !NOT_A_SKILL.test(s) && s.length >= 2 && s.length <= 60 && s.split(/\s+/).length <= 7 && !/[@]|https?:/i.test(s));
  return uniq(ok, 30);
}

const DEGREE = /\b(?:B\.?\s?Com|M\.?\s?Com|B\.?\s?Tech|M\.?\s?Tech|B\.?E\.|M\.?E\.|MBA|PGDM|BBA|BCA|MCA|B\.?\s?Sc|M\.?\s?Sc|ICWA|CMA|LLB|LLM|Ph\.?D|Diploma|Chartered Accountant|Company Secretary|Higher Secondary|(?:Bachelor|Master)s?(?:'s)? (?:of|in) [A-Za-z ]{3,30})\b\.?/g;

export function extractEducation(lines: string[]): string[] {
  const fromSection = section(lines, EDU_HEAD, 12).map(clean).filter((l) => l.length >= 3 && l.length <= 110);
  if (fromSection.length) return uniq(fromSection, 8);
  const found: string[] = [];
  for (const l of lines) for (const m of l.matchAll(DEGREE)) found.push(m[0].replace(/\s+/g, " ").trim());
  return uniq(found, 6);
}

export const COMPANY_WORDS = /\b(?:ltd|limited|pvt|private|llp|inc|corp|corporation|services|solutions|technologies|industries|enterprises|bank|group|co|company|consultants|consulting|labs|mills|textiles|exports|traders|logistics|systems|associates|foods|pharma|motors|works|university|college|institute|school|hospital|foundation|trust)\b\.?/i;

/** Takes a stray full stop off a name, but keeps the one in "Pvt. Ltd." or "Inc.". */
export const tidyName = (n: string): string => n.replace(/\s+/g, " ").replace(/[,;:]+$/, "").replace(/(?<!\b(?:ltd|pvt|inc|co|corp|llp|pte|sr|jr|dr))\.$/i, "").trim();
export const ROLE_WORDS = /\b(?:accountant|executive|manager|engineer|analyst|officer|supervisor|assistant|head|lead|director|associate|specialist|chemist|developer|consultant|coordinator|administrator|clerk|intern|trainee|president|recruiter|senior|junior|sr|jr)\b/i;
export const DATE_LINE = /(?:19|20)\d{2}|\b(?:present|till date|to date|current)\b/i;

/** "Prime Payroll Services, Bengaluru - Payroll Executive (Jan 2019 - Present)" -> "Prime Payroll Services". */
function employerOf(line: string): string | null {
  if (/^\s*[•·▪●■◦○]/.test(line)) return null; // a bullet describes a job, it does not name an employer
  if (!DATE_LINE.test(line) && !COMPANY_WORDS.test(line)) return null;
  const parts = clean(line).replace(/\(.*$/, "").split(/\s*[|–—]\s*|\s+-\s+|,\s+(?=[A-Z])/).map((p) => p.trim()).filter(Boolean);
  const cand = parts.find((p) => COMPANY_WORDS.test(p)) ?? parts.find((p) => !ROLE_WORDS.test(p) && !DATE_LINE.test(p) && /^[A-Z]/.test(p));
  const name = cand ? tidyName(cand) : null;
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
