// Policy and handbook rules, pure (T18): filling a template, the legal-review state, the handbook text, acknowledgements, and
// the POSH committee and annual report checks.
import { escapeValue } from "@/lib/docs/template";
import { formatDateLong } from "@/lib/docs/format";
import { addDaysUtc, daysBetween, isoDate, parseDateInput, utcDate } from "./dates";
import type { PolicyField, PolicyTemplate } from "./policy-templates";

// ── Legal review (T18.7) ─────────────────────────────────────────────────────

export const REVIEW_NEEDED = "Legal review needed before client use";
/** Printed at the top of every PDF whose wording has not been confirmed as checked by a lawyer. */
export const DRAFT_NOTICE = "DRAFT: this wording has not been checked by a lawyer. Do not use it with employees until it has been.";
export const REVIEW_EVERY_MONTHS = 12;

export type ReviewState = { state: "needed" | "due" | "ok"; label: string; tone: "red" | "blue" | "green" };

/** A template is "ok" only when a lawyer's review date is recorded and is under a year old. No date at all means review is needed. */
export function reviewState(reviewedOn: string | null | undefined, today: Date): ReviewState {
  const d = parseDateInput(reviewedOn ?? undefined);
  if (!d || d === "invalid") return { state: "needed", label: REVIEW_NEEDED, tone: "red" };
  const months = (today.getUTCFullYear() - d.getUTCFullYear()) * 12 + (today.getUTCMonth() - d.getUTCMonth());
  if (months >= REVIEW_EVERY_MONTHS) return { state: "due", label: `Legal review is due again (last checked ${isoDate(d)})`, tone: "blue" };
  return { state: "ok", label: `Checked by a lawyer on ${isoDate(d)}`, tone: "green" };
}

// ── Filling a template (T18.2) ───────────────────────────────────────────────

export type Values = Record<string, string>;

export const defaultValues = (t: Pick<PolicyTemplate, "fields">): Values => Object.fromEntries(t.fields.map((f) => [f.key, f.default]));

const clean = (s: string, multiline: boolean): string => s.replace(multiline ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g : /[\u0000-\u001f\u007f]/g, " ").trim();

/** Checks and cleans typed values against the template's fields. Unknown keys are dropped. */
export function checkValues(fields: readonly PolicyField[], raw: Values): { ok: true; values: Values } | { ok: false; errors: Record<string, string> } {
  const values: Values = {}, errors: Record<string, string> = {};
  for (const f of fields) {
    const v = clean(raw[f.key] ?? "", f.kind === "longtext");
    if (!v) { if (f.required) errors[f.key] = "Fill this in"; values[f.key] = ""; continue; }
    if (f.kind === "number") {
      const n = Number(v.replace(/,/g, ""));
      if (!Number.isFinite(n) || n < 0 || n > 10_000_000) { errors[f.key] = "Enter a number, zero or more"; continue; }
      values[f.key] = String(Math.round(n * 100) / 100);
    } else if (v.length > (f.kind === "longtext" ? 2000 : 300)) errors[f.key] = `Keep this under ${f.kind === "longtext" ? 2000 : 300} characters`;
    else values[f.key] = v;
  }
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, values };
}

export const AUTO_KEYS = ["company", "effective", "version"];
export interface Auto { company: string; effective: Date; version: number }

/** Fills {{field}} marks in one pass, so a value that itself contains "{{x}}" is never read as a field. Values are escaped so they cannot change the layout. */
export function fillPolicy(body: string, fields: readonly PolicyField[], values: Values, auto: Auto | null): { text: string; unknown: string[] } {
  const known = new Map<string, string>(fields.map((f) => [f.key, values[f.key] ?? ""]));
  if (auto) {
    known.set("company", auto.company);
    known.set("effective", formatDateLong(isoDate(auto.effective)));
    known.set("version", String(auto.version));
  }
  const unknown: string[] = [];
  const text = body.replace(/\{\{\s*([a-zA-Z][a-zA-Z0-9]*)\s*\}\}/g, (_m, key: string) => {
    if (!known.has(key)) { if (!auto && AUTO_KEYS.includes(key)) return `{{${key}}}`; unknown.push(key); return ""; }
    return escapeValue(known.get(key)!).replace(/\{\{/g, "{ {").replace(/\}\}/g, "} }");
  });
  return { text, unknown };
}

/** Stored policy text keeps {{company}}, {{effective}} and {{version}} as marks (fill with auto null), so each version shows its own. This fills them in for the PDF. */
export const resolveAuto = (text: string, auto: Auto): string => fillPolicy(text, [], {}, auto).text;

/** Marks left in edited text that are not one of the three automatic ones. */
export const strayMarks = (text: string): string[] => [...new Set([...text.matchAll(/\{\{\s*([^{}]*?)\s*\}\}/g)].map((m) => m[1]!).filter((k) => !AUTO_KEYS.includes(k)))];

/** The effective-from date: within a year back (to record an older policy) and two years ahead. */
export function parseEffective(raw: string | undefined, today: Date): { ok: true; date: Date } | { ok: false; error: string } {
  const d = parseDateInput(raw);
  if (!d) return { ok: false, error: "Enter the date the policy takes effect" };
  if (d === "invalid") return { ok: false, error: "Enter the effective date as a date" };
  if (daysBetween(d, today) > 730 || daysBetween(today, d) > 730) return { ok: false, error: "The effective date should be within two years of today" };
  return { ok: true, date: d };
}

export const MAX_BODY = 60_000;
export function checkBody(text: string): string | null {
  const t = text.replace(/\r\n?/g, "\n").trim();
  if (t.length < 20) return "The policy text is too short";
  if (t.length > MAX_BODY) return `The policy text is too long (limit ${MAX_BODY.toLocaleString("en-IN")} characters)`;
  return null;
}

/** The text the PDF is made from. A banner heads wording not confirmed as checked by a lawyer. */
export const withDraftNotice = (text: string, reviewed: boolean): string => (reviewed ? text : `>< **${DRAFT_NOTICE}**\n\n${text}`);

// ── Handbook (T18.3) ─────────────────────────────────────────────────────────

export interface HandbookItem { policyId: string; versionId: string; title: string; version: number; effectiveFrom: string; body: string; reviewed: boolean }

/** One document: an introduction, a contents list, then each policy on its own page. Page numbers are not in the list (the PDF has them in its footer). */
export function handbookText(p: { company: string; intro: string; effective: Date; version: number; items: readonly HandbookItem[] }): string {
  const out: string[] = [];
  out.push(`${p.company}`, "", `Employee handbook, version ${p.version}, effective ${formatDateLong(isoDate(p.effective))}.`, "");
  if (p.intro.trim()) out.push(escapeValue(p.intro), "");
  out.push("## Contents", "");
  p.items.forEach((i, n) => out.push(`${n + 1}. ${escapeValue(i.title)} (version ${i.version}, effective ${formatDateLong(i.effectiveFrom)})`));
  p.items.forEach((i, n) => {
    out.push("", "+++", "", `# ${n + 1}. ${escapeValue(i.title)}`, "", `Version ${i.version}, effective ${formatDateLong(i.effectiveFrom)}.`, "", i.body.trim());
  });
  return out.join("\n");
}

export function checkHandbook(items: readonly unknown[], title: string, intro: string): string | null {
  if (title.trim().length < 3 || title.trim().length > 120) return "Give the handbook a name of 3 to 120 characters";
  if (items.length === 0) return "Choose at least one policy";
  if (items.length > 30) return "A handbook holds at most 30 policies";
  if (intro.length > 3000) return "Keep the introduction under 3000 characters";
  return null;
}

// ── Acknowledgements (T18.5) ─────────────────────────────────────────────────

export type AckState = "ACKNOWLEDGED" | "OPENED" | "SENT" | "NOT_SENT";
export function ackState(a: { acknowledgedAt: Date | null; openedAt: Date | null; sentAt: Date | null }): AckState {
  return a.acknowledgedAt ? "ACKNOWLEDGED" : a.openedAt ? "OPENED" : a.sentAt ? "SENT" : "NOT_SENT";
}
export const ACK_LABEL: Record<AckState, string> = { ACKNOWLEDGED: "Acknowledged", OPENED: "Opened, not acknowledged", SENT: "Sent, not opened", NOT_SENT: "Could not be sent" };

export function ackSummary(rows: ReadonlyArray<{ acknowledgedAt: Date | null; openedAt: Date | null; sentAt: Date | null }>): { total: number; done: number; waiting: number; percent: number } {
  const done = rows.filter((r) => r.acknowledgedAt).length;
  return { total: rows.length, done, waiting: rows.length - done, percent: rows.length ? Math.round((done / rows.length) * 100) : 0 };
}

export const REMIND_GAP_DAYS = 2, REMIND_MAX = 5;
/** A reminder goes at most every two days and five times in all; never once the person has acknowledged. */
export function canRemind(a: { acknowledgedAt: Date | null; lastRemindedAt: Date | null; remindCount: number }, now: Date): boolean {
  if (a.acknowledgedAt || a.remindCount >= REMIND_MAX) return false;
  return !a.lastRemindedAt || now.getTime() - a.lastRemindedAt.getTime() >= REMIND_GAP_DAYS * 86_400_000;
}

export const ACK_DAY_CHOICES = [14, 30, 60, 90] as const;

/** The name typed to acknowledge must look like a name: letters, spaces and common marks, 2 to 80 characters. */
export function checkAckName(raw: string): { ok: true; name: string } | { ok: false; error: string } {
  const name = raw.replace(/\s+/g, " ").trim();
  if (name.length < 2 || name.length > 80) return { ok: false, error: "Type your full name" };
  if (/[<>{}\u0000-\u001f]/.test(name)) return { ok: false, error: "Your name has marks that are not allowed" };
  return { ok: true, name };
}

// ── POSH committee and annual report (T18.6) ─────────────────────────────────

export type PoshRole = "PRESIDING" | "MEMBER" | "EXTERNAL";
export const POSH_ROLE_LABEL: Record<PoshRole, string> = { PRESIDING: "Presiding Officer", MEMBER: "Employee member", EXTERNAL: "External member" };
export interface PoshMember { name: string; role: PoshRole; woman: boolean; contact: string; termEndsOn: string | null }

/** Reads the members text, one line each: "Name | role | woman or man | phone or email | term end (optional)". Returns the line that is wrong, if any. */
export function parseMembers(text: string): { ok: true; members: PoshMember[] } | { ok: false; error: string } {
  const members: PoshMember[] = [];
  const lines = text.replace(/\r\n?/g, "\n").split("\n").map((l) => l.trim()).filter(Boolean);
  if (lines.length > 20) return { ok: false, error: "A committee has at most 20 members listed" };
  for (const [i, line] of lines.entries()) {
    const c = line.split("|").map((x) => x.trim());
    const where = `Line ${i + 1}`;
    if (c.length < 3) return { ok: false, error: `${where}: write name | role | woman or man | contact | term end` };
    const name = c[0]!.replace(/\s+/g, " ");
    if (name.length < 2 || name.length > 80) return { ok: false, error: `${where}: the name is 2 to 80 characters` };
    const role = ({ presiding: "PRESIDING", "presiding officer": "PRESIDING", chair: "PRESIDING", member: "MEMBER", employee: "MEMBER", external: "EXTERNAL", "external member": "EXTERNAL" } as Record<string, PoshRole>)[c[1]!.toLowerCase()];
    if (!role) return { ok: false, error: `${where}: the role is presiding, member or external` };
    const g = c[2]!.toLowerCase();
    if (!["woman", "w", "female", "man", "m", "male", "other"].includes(g)) return { ok: false, error: `${where}: write woman, man or other` };
    const contact = (c[3] ?? "").slice(0, 120);
    const term = c[4] ? parseDateInput(c[4]) : null;
    if (term === "invalid") return { ok: false, error: `${where}: the term end must be a date like 2028-03-31` };
    members.push({ name, role, woman: ["woman", "w", "female"].includes(g), contact, termEndsOn: term ? isoDate(term) : null });
  }
  return { ok: true, members };
}

export const membersToText = (m: readonly PoshMember[]): string => m.map((x) => [x.name, ({ PRESIDING: "presiding", MEMBER: "member", EXTERNAL: "external" } as const)[x.role], x.woman ? "woman" : "man", x.contact, x.termEndsOn ?? ""].join(" | ").replace(/( \| )+$/, "")).join("\n");

export function readMembers(json: unknown): PoshMember[] {
  if (!Array.isArray(json)) return [];
  return json.flatMap((m): PoshMember[] => {
    if (!m || typeof m !== "object") return [];
    const o = m as Record<string, unknown>;
    if (typeof o.name !== "string" || (o.role !== "PRESIDING" && o.role !== "MEMBER" && o.role !== "EXTERNAL")) return [];
    return [{ name: o.name, role: o.role, woman: o.woman === true, contact: typeof o.contact === "string" ? o.contact : "", termEndsOn: typeof o.termEndsOn === "string" ? o.termEndsOn : null }];
  });
}

export interface PoshNote { level: "problem" | "watch"; message: string }

/** What the 2013 Act asks of an Internal Committee, checked against the list. These are prompts for the consultant, not a legal opinion. */
export function poshCheck(members: readonly PoshMember[], today: Date, headcount?: number): PoshNote[] {
  const n: PoshNote[] = [];
  if (headcount !== undefined && headcount < 10) n.push({ level: "watch", message: `This client has ${headcount} employees. An Internal Committee is required where there are 10 or more; below that, complaints go to the district's Local Committee.` });
  if (members.length === 0) { n.push({ level: "problem", message: "No committee is recorded yet." }); return n; }
  const presiding = members.filter((m) => m.role === "PRESIDING");
  if (presiding.length !== 1) n.push({ level: "problem", message: presiding.length === 0 ? "There is no Presiding Officer. The Act asks for a senior woman employee." : "There is more than one Presiding Officer." });
  else if (!presiding[0]!.woman) n.push({ level: "problem", message: "The Presiding Officer should be a woman employed at a senior level." });
  if (!members.some((m) => m.role === "EXTERNAL")) n.push({ level: "problem", message: "There is no external member (from an NGO or someone familiar with these issues)." });
  if (members.filter((m) => m.role === "MEMBER").length < 2) n.push({ level: "problem", message: "At least two employee members are needed besides the Presiding Officer." });
  if (members.length < 4) n.push({ level: "watch", message: "A committee usually has at least four members: a Presiding Officer, two employees and one external member." });
  if (members.filter((m) => m.woman).length * 2 < members.length) n.push({ level: "problem", message: "At least half of the members should be women." });
  for (const m of members) {
    if (!m.termEndsOn) continue;
    const left = daysBetween(today, new Date(`${m.termEndsOn}T00:00:00.000Z`));
    if (left < 0) n.push({ level: "problem", message: `${m.name}'s term ended on ${m.termEndsOn}. A member's term is up to three years.` });
    else if (left <= 60) n.push({ level: "watch", message: `${m.name}'s term ends on ${m.termEndsOn}.` });
  }
  return n;
}

export interface ReportDue { year: number; dueOn: Date; daysLeft: number; status: "overdue" | "due_soon" | "not_yet_due" }

/**
 * The annual report on complaints for calendar year Y is due by 31 January of Y+1 (some districts ask for another date, so
 * the page says to check). Returns the earliest report not yet filed, or null when everything is filed up to the one due next.
 */
export function reportDue(today: Date, filedYears: readonly number[], committeeSince: Date | null): ReportDue | null {
  const thisYear = today.getUTCFullYear();
  const first = committeeSince ? committeeSince.getUTCFullYear() : thisYear - 1;
  for (let y = Math.max(first, thisYear - 1); y <= thisYear; y++) {
    if (filedYears.includes(y)) continue;
    const dueOn = utcDate(y + 1, 1, 31);
    const daysLeft = daysBetween(today, dueOn);
    if (daysLeft < 0) return { year: y, dueOn, daysLeft, status: "overdue" };
    if (daysLeft <= 45) return { year: y, dueOn, daysLeft, status: "due_soon" };
    return { year: y, dueOn, daysLeft, status: "not_yet_due" };
  }
  return null;
}

/** When to tell the consultants about a due report: 30 days before, a week before, on the day, and a week after. */
export function reportReminder(daysLeft: number): { key: string; title: string } | null {
  if (daysLeft === 30) return { key: "month", title: "is due in 30 days" };
  if (daysLeft === 7) return { key: "week", title: "is due in a week" };
  if (daysLeft === 0) return { key: "today", title: "is due today" };
  if (daysLeft === -7) return { key: "late", title: "is a week overdue" };
  return null;
}

export const addDays = addDaysUtc;
