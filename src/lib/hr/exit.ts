// Exit rules, pure (T17): how an exit is logged, the default handover and asset lists, the exit interview, and attrition
// numbers that the reports (T23) can reuse.
import { addDaysUtc, daysBetween, isoDate, parseDateInput } from "./dates";
import type { TemplateItem } from "./onboarding";

export type ExitKind = "RESIGNATION" | "TERMINATION" | "OTHER";
export const EXIT_KIND_LABEL: Record<ExitKind, string> = { RESIGNATION: "Resignation", TERMINATION: "Termination", OTHER: "Other (retirement, end of contract, absconding)" };
export const EXIT_KINDS = Object.keys(EXIT_KIND_LABEL) as ExitKind[];

/** Reasons for leaving, grouped for the attrition numbers: the first group is the employee's choice. */
export const REASONS = {
  voluntary: ["Better opportunity", "Higher studies", "Relocation", "Personal or family", "Health", "Compensation", "Career change"],
  involuntary: ["Performance", "Conduct", "Redundancy or restructuring", "End of contract", "Retirement"],
  other: ["Other"],
} as const;
export const REASON_LIST: readonly string[] = [...REASONS.voluntary, ...REASONS.involuntary, ...REASONS.other];
export const isVoluntary = (reason: string | null | undefined): boolean => (REASONS.voluntary as readonly string[]).includes(reason ?? "");

/** The last working day when none is given: the notice period counted from the day notice was given. */
export const defaultLastWorkingDay = (given: Date, noticeDays: number): Date => addDaysUtc(given, Math.max(0, noticeDays));

export interface ExitInput { kind: ExitKind; noticeGivenOn: Date; lastWorkingOn: Date; noticeDays: number; reason: string; reasonCategory: string | null }

export function parseExit(raw: { kind?: string; noticeGivenOn?: string; lastWorkingOn?: string; noticeDays?: string; reason?: string; reasonCategory?: string }, fallbackNoticeDays: number | null, today: Date): { ok: true; data: ExitInput } | { ok: false; error: string } {
  const kind = EXIT_KINDS.find((k) => k === raw.kind);
  if (!kind) return { ok: false, error: "Choose resignation, termination or other" };
  const given = parseDateInput(raw.noticeGivenOn);
  if (!given || given === "invalid") return { ok: false, error: kind === "RESIGNATION" ? "Enter the date the resignation was given" : "Enter the date the notice was given" };
  if (daysBetween(given, today) > 365 || daysBetween(today, given) > 30) return { ok: false, error: "The notice date should be within the last year and not more than a month ahead" };
  const noticeText = (raw.noticeDays ?? "").trim();
  const noticeDays = noticeText === "" ? (fallbackNoticeDays ?? 30) : Number(noticeText);
  if (!Number.isInteger(noticeDays) || noticeDays < 0 || noticeDays > 365) return { ok: false, error: "Notice period is a whole number of days, 0 to 365" };
  const lwdRaw = parseDateInput(raw.lastWorkingOn);
  if (lwdRaw === "invalid") return { ok: false, error: "Enter the last working day as a date" };
  const lastWorkingOn = lwdRaw ?? defaultLastWorkingDay(given, noticeDays);
  if (lastWorkingOn.getTime() < given.getTime()) return { ok: false, error: "The last working day cannot be before the notice date" };
  if (daysBetween(given, lastWorkingOn) > 400) return { ok: false, error: "The last working day is too far from the notice date" };
  const reason = (raw.reason ?? "").replace(/\s+/g, " ").trim();
  if (reason.length < 3 || reason.length > 400) return { ok: false, error: "Write the reason in 3 to 400 characters" };
  const category = REASON_LIST.find((r) => r === raw.reasonCategory) ?? null;
  return { ok: true, data: { kind, noticeGivenOn: given, lastWorkingOn, noticeDays, reason, reasonCategory: category } };
}

/** How much of the notice was served, for the worksheet: days from the notice date to the last working day. */
export const noticeServed = (given: Date, lastWorkingOn: Date): number => Math.max(0, daysBetween(given, lastWorkingOn));

export function exitStage(lastWorkingOn: Date, today: Date): { label: string; tone: "blue" | "red" | "dim"; days: number } {
  const days = daysBetween(today, lastWorkingOn);
  if (days > 0) return { label: `${days} day${days === 1 ? "" : "s"} to go`, tone: "blue", days };
  if (days === 0) return { label: "Last day today", tone: "red", days };
  return { label: `Last day was ${-days} day${days === -1 ? "" : "s"} ago`, tone: "red", days };
}

// ── Handover and assets ──────────────────────────────────────────────────────

export type ExitScope = "EXIT_HANDOVER" | "EXIT_ASSET";
export const DEFAULT_HANDOVER: readonly TemplateItem[] = [
  { category: "HANDOVER", title: "Handover note for current work written", owner: "Employee", offsetDays: -5 },
  { category: "HANDOVER", title: "Pending tasks and files handed to the reporting manager", owner: "Employee", offsetDays: -3 },
  { category: "HANDOVER", title: "Client, vendor and customer contacts passed on", owner: "Employee", offsetDays: -3 },
  { category: "HANDOVER", title: "Knowledge transfer to the replacement done", owner: "Reporting manager", offsetDays: -1 },
  { category: "IT", title: "Email forwarding and auto-reply set", owner: "Client IT", offsetDays: 0 },
  { category: "IT", title: "System, email and building access removed", owner: "Client IT", offsetDays: 0 },
  { category: "FORM", title: "Resignation accepted in writing", owner: "HR consultant", offsetDays: -20 },
  { category: "FORM", title: "Exit interview done", owner: "HR consultant", offsetDays: -2 },
];
export const DEFAULT_ASSETS: readonly TemplateItem[] = [
  { category: "ASSET", title: "Laptop, charger and bag returned", owner: "Client IT", offsetDays: 0 },
  { category: "ASSET", title: "ID card and access card returned", owner: "Client admin", offsetDays: 0 },
  { category: "ASSET", title: "Mobile phone and SIM returned", owner: "Client IT", offsetDays: 0 },
  { category: "ASSET", title: "Keys, uniform and tools returned", owner: "Client admin", offsetDays: 0 },
  { category: "ASSET", title: "Company papers and files returned", owner: "Reporting manager", offsetDays: 0 },
  { category: "OTHER", title: "No dues or advances pending with accounts", owner: "Client accounts", offsetDays: 0 },
];

// ── Exit interview ───────────────────────────────────────────────────────────

export interface InterviewQuestion { key: string; label: string; kind: "text" | "rating" | "yesno" | "reason" }
export const INTERVIEW_QUESTIONS: readonly InterviewQuestion[] = [
  { key: "mainReason", label: "The main reason for leaving", kind: "reason" },
  { key: "newPlan", label: "What are you going on to do? (optional)", kind: "text" },
  { key: "liked", label: "What did you like most about working here?", kind: "text" },
  { key: "improve", label: "What should the company do better?", kind: "text" },
  { key: "managerRating", label: "How would you rate your manager? (1 low, 5 high)", kind: "rating" },
  { key: "workRating", label: "How would you rate the work and growth you got? (1 low, 5 high)", kind: "rating" },
  { key: "payRating", label: "How would you rate pay and benefits? (1 low, 5 high)", kind: "rating" },
  { key: "recommend", label: "Would you recommend the company to a friend?", kind: "yesno" },
  { key: "rehire", label: "HR view: would the company re-hire this person?", kind: "yesno" },
  { key: "comments", label: "Anything else", kind: "text" },
];
export type Interview = Record<string, string>;

export function parseInterview(raw: Record<string, string>): { ok: true; data: Interview } | { ok: false; error: string } {
  const out: Interview = {};
  for (const q of INTERVIEW_QUESTIONS) {
    const v = (raw[q.key] ?? "").replace(/\s+/g, " ").trim();
    if (!v) continue;
    if (q.kind === "rating" && !/^[1-5]$/.test(v)) return { ok: false, error: `${q.label}: choose 1 to 5` };
    if (q.kind === "yesno" && !["yes", "no", "maybe"].includes(v)) return { ok: false, error: `${q.label}: choose yes, no or maybe` };
    if (q.kind === "reason" && !REASON_LIST.includes(v)) return { ok: false, error: "Choose one of the listed reasons" };
    if (q.kind === "text" && v.length > 800) return { ok: false, error: `${q.label}: keep it under 800 characters` };
    out[q.key] = v;
  }
  if (Object.keys(out).length === 0) return { ok: false, error: "Fill in at least one answer" };
  return { ok: true, data: out };
}

export function readInterview(json: unknown): Interview | null {
  if (!json || typeof json !== "object") return null;
  const out: Interview = {};
  for (const q of INTERVIEW_QUESTIONS) { const v = (json as Record<string, unknown>)[q.key]; if (typeof v === "string" && v) out[q.key] = v; }
  return Object.keys(out).length ? out : null;
}

// ── Attrition ────────────────────────────────────────────────────────────────

export interface Span { joinedOn: Date | null; exitedOn: Date | null; reason?: string | null }

/** Headcount on a date: joined on or before it and not yet gone. No joining date counts as always there. */
export const headcountOn = (people: readonly Span[], date: Date): number => people.filter((p) => (!p.joinedOn || p.joinedOn.getTime() <= date.getTime()) && (!p.exitedOn || p.exitedOn.getTime() > date.getTime())).length;

export interface Attrition { opening: number; closing: number; average: number; exits: number; voluntary: number; involuntary: number; ratePercent: number | null }

/** People who left in [from, to] (inclusive) against the average headcount. Rate is the share of the average who left, as a percentage. */
export function attrition(people: readonly Span[], from: Date, to: Date): Attrition {
  const opening = headcountOn(people, from), closing = headcountOn(people, addDaysUtc(to, 1));
  const left = people.filter((p) => p.exitedOn && p.exitedOn.getTime() >= from.getTime() && p.exitedOn.getTime() <= to.getTime());
  const voluntary = left.filter((p) => isVoluntary(p.reason)).length;
  const average = (opening + closing) / 2;
  return { opening, closing, average, exits: left.length, voluntary, involuntary: left.length - voluntary, ratePercent: average > 0 ? Math.round((left.length / average) * 1000) / 10 : null };
}

/** Exits and joiners for each of the last `months` months ending with the month of `today`, oldest first. */
export function monthlyMovement(people: readonly Span[], today: Date, months: number): Array<{ month: string; joined: number; left: number }> {
  const out: Array<{ month: string; joined: number; left: number }> = [];
  for (let i = months - 1; i >= 0; i--) {
    const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - i, 1));
    const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
    const inMonth = (d: Date | null) => !!d && d.getTime() >= start.getTime() && d.getTime() < end.getTime();
    out.push({ month: isoDate(start).slice(0, 7), joined: people.filter((p) => inMonth(p.joinedOn)).length, left: people.filter((p) => inMonth(p.exitedOn)).length });
  }
  return out;
}

export function reasonCounts(people: readonly Span[]): Array<{ reason: string; count: number }> {
  const m = new Map<string, number>();
  for (const p of people) if (p.exitedOn) m.set(p.reason || "Not recorded", (m.get(p.reason || "Not recorded") ?? 0) + 1);
  return [...m.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason));
}
