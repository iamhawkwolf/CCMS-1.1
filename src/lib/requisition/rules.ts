// T5 rules for a requisition itself: where it came from, its details, how old it is, and the status changes allowed.
// Pure functions only, so they are easy to test; the database code lives in services/requisition-admin.ts.
import type { RequisitionPriority, RequisitionSource, RequisitionStatus } from "@prisma/client";
import { daysUntil } from "@/lib/time";

const IST_MS = 330 * 60 * 1000;
const DAY_MS = 86_400_000;

// ---- Labels -------------------------------------------------------------------------------------------------

export const SOURCE_LABEL: Record<RequisitionSource, string> = {
  PORTAL: "Client portal",
  PHONE: "Phone call",
  WHATSAPP: "WhatsApp",
  EMAIL: "Email",
  CONSULTANT: "Other (logged by consultant)",
};
/** What a consultant can pick when logging on a client's behalf. "PORTAL" only ever comes from the portal itself. */
export const LOGGABLE_SOURCES: readonly RequisitionSource[] = ["PHONE", "WHATSAPP", "EMAIL", "CONSULTANT"];

export const STATUS_LABEL: Record<RequisitionStatus, string> = { OPEN: "Open", ON_HOLD: "On hold", CLOSED: "Filled", CANCELLED: "Cancelled" };
export const STATUSES: readonly RequisitionStatus[] = ["OPEN", "ON_HOLD", "CLOSED", "CANCELLED"];

export const PRIORITY_LABEL: Record<RequisitionPriority, string> = { LOW: "Low", NORMAL: "Normal", HIGH: "High", URGENT: "Urgent" };
export const PRIORITIES: readonly RequisitionPriority[] = ["LOW", "NORMAL", "HIGH", "URGENT"];

/** Statuses in which the requisition is still being worked (profiles can be added only when OPEN). */
export const ACTIVE_STATUSES: readonly RequisitionStatus[] = ["OPEN", "ON_HOLD"];

// ---- Status changes (T5.4) ----------------------------------------------------------------------------------

export type StatusAction = "HOLD" | "CANCEL" | "REOPEN";

const TARGET: Record<StatusAction, RequisitionStatus> = { HOLD: "ON_HOLD", CANCEL: "CANCELLED", REOPEN: "OPEN" };
const ALLOWED_FROM: Record<StatusAction, readonly RequisitionStatus[]> = {
  HOLD: ["OPEN"],
  CANCEL: ["OPEN", "ON_HOLD"],
  // "Reopen" also resumes a requisition that was on hold, and brings back a filled or cancelled one.
  REOPEN: ["ON_HOLD", "CLOSED", "CANCELLED"],
};

export const statusAfter = (action: StatusAction): RequisitionStatus => TARGET[action];

/** Which actions the current status offers, in the order the buttons are shown. */
export function availableActions(status: RequisitionStatus): StatusAction[] {
  return (["HOLD", "CANCEL", "REOPEN"] as const).filter((a) => ALLOWED_FROM[a].includes(status));
}

export const MIN_REASON = 3;
export const MAX_REASON = 300;

export type Checked<T> = { ok: true; value: T } | { ok: false; error: string };

/** Every hold, cancel and reopen needs a reason, so the timeline can say why. */
export function checkStatusChange(from: RequisitionStatus, action: StatusAction, reason: string | null | undefined): Checked<{ to: RequisitionStatus; reason: string }> {
  if (!ALLOWED_FROM[action].includes(from)) {
    const verb = { HOLD: "put on hold", CANCEL: "cancelled", REOPEN: "reopened" }[action];
    return { ok: false, error: `A requisition that is ${STATUS_LABEL[from].toLowerCase()} cannot be ${verb}.` };
  }
  const r = (reason ?? "").trim();
  if (r.length < MIN_REASON) return { ok: false, error: "Give a reason (a few words) so the history makes sense later." };
  return { ok: true, value: { to: TARGET[action], reason: r.slice(0, MAX_REASON) } };
}

// ---- Ageing (T5.6, T5.7) ------------------------------------------------------------------------------------

/** Whole IST calendar days since 1970: two instants on the same Indian date have the same number. */
export const istDay = (d: Date): number => Math.floor((d.getTime() + IST_MS) / DAY_MS);
/** The instant an IST calendar day starts. */
export const istDayStart = (day: number): Date => new Date(day * DAY_MS - IST_MS);

/** Days the requisition has been (or was, until it ended) open, by the Indian calendar. */
export function ageDays(createdAt: Date, endedAt: Date | null, now: Date): number {
  return Math.max(0, istDay(endedAt ?? now) - istDay(createdAt));
}

export interface AgeBand { key: string; label: string; min: number; max: number | null }
export const AGE_BANDS: readonly AgeBand[] = [
  { key: "lt15", label: "Under 15 days", min: 0, max: 14 },
  { key: "15to29", label: "15 to 29 days", min: 15, max: 29 },
  { key: "30to59", label: "30 to 59 days", min: 30, max: 59 },
  { key: "60plus", label: "60 days or more", min: 60, max: null },
];

export const bandByKey = (key: string): AgeBand | undefined => AGE_BANDS.find((b) => b.key === key);

/** The createdAt window (from inclusive, before exclusive) a requisition must fall in to be in this band today. */
export function bandWindow(band: AgeBand, now: Date): { from: Date | null; before: Date } {
  const today = istDay(now);
  return { from: band.max === null ? null : istDayStart(today - band.max), before: istDayStart(today - band.min + 1) };
}

/** Open and past its deadline. A requisition on hold, filled or cancelled is never "overdue". */
export function isOverdue(r: { status: RequisitionStatus; deadline: Date | null }, now: Date): boolean {
  return r.status === "OPEN" && r.deadline !== null && daysUntil(r.deadline, now) < 0;
}

/** Days until the deadline for an open requisition (negative when overdue), or null when there is none to watch. */
export function deadlineDays(r: { status: RequisitionStatus; deadline: Date | null }, now: Date): number | null {
  return r.status === "OPEN" && r.deadline ? daysUntil(r.deadline, now) : null;
}

// ---- Details (T5.1, T5.2) -----------------------------------------------------------------------------------

export interface RequisitionDetails {
  title: string;
  /** The client's department the role is in, or null. */
  department: string | null;
  openings: number;
  source: RequisitionSource;
  location: string | null;
  experienceMin: number | null;
  experienceMax: number | null;
  skills: string[];
  budgetMin: number | null;
  budgetMax: number | null;
  noticeMaxDays: number | null;
  /** "YYYY-MM-DD" as typed in a date box, or null. Stored as UTC midnight of that date, like every due date. */
  deadline: string | null;
  priority: RequisitionPriority;
  notes: string | null;
}

export type RawForm = Record<string, FormDataEntryValue | null | undefined>;

const text = (raw: RawForm, k: string): string => (typeof raw[k] === "string" ? (raw[k] as string).trim() : "");

/** "Excel, Tally; GST" or one per line -> ["Excel","Tally","GST"]. Case-insensitive duplicates dropped, 30 skills of 40 characters at most. */
export function parseSkills(input: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of input.split(/[,;\n]/)) {
    const s = part.trim().replace(/\s+/g, " ").slice(0, 40);
    if (!s || seen.has(s.toLowerCase())) continue;
    seen.add(s.toLowerCase());
    out.push(s);
    if (out.length === 30) break;
  }
  return out;
}

function wholeNumber(raw: RawForm, k: string, label: string, max: number): Checked<number | null> {
  const t = text(raw, k);
  if (t === "") return { ok: true, value: null };
  const n = Number(t);
  if (!Number.isInteger(n) || n < 0) return { ok: false, error: `${label} must be a whole number, zero or more.` };
  if (n > max) return { ok: false, error: `${label} looks too large.` };
  return { ok: true, value: n };
}

const isRealDate = (s: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);

/** Turns the form into details, or the first thing wrong in words a person can act on. */
export function parseRequisitionForm(raw: RawForm, opts: { allowedSources: readonly RequisitionSource[] }): Checked<RequisitionDetails> {
  const title = text(raw, "title");
  if (title.length < 2) return { ok: false, error: "Enter the role." };
  if (title.length > 120) return { ok: false, error: "The role title is too long (120 characters at most)." };

  const openings = wholeNumber(raw, "openings", "Openings", 500);
  if (!openings.ok) return openings;
  if (!openings.value || openings.value < 1) return { ok: false, error: "Openings must be at least 1." };

  const source = text(raw, "source") as RequisitionSource;
  if (!opts.allowedSources.includes(source)) return { ok: false, error: "Choose how the requisition came in (phone call, WhatsApp, email or other)." };

  const priorityText = text(raw, "priority") || "NORMAL";
  if (!(PRIORITIES as readonly string[]).includes(priorityText)) return { ok: false, error: "Choose a priority from the list." };

  const expMin = wholeNumber(raw, "experienceMin", "Minimum experience", 60);
  if (!expMin.ok) return expMin;
  const expMax = wholeNumber(raw, "experienceMax", "Maximum experience", 60);
  if (!expMax.ok) return expMax;
  if (expMin.value !== null && expMax.value !== null && expMin.value > expMax.value) return { ok: false, error: "Minimum experience is more than the maximum." };

  const budMin = wholeNumber(raw, "budgetMin", "Budget minimum", 1_000_000_000);
  if (!budMin.ok) return budMin;
  const budMax = wholeNumber(raw, "budgetMax", "Budget maximum", 1_000_000_000);
  if (!budMax.ok) return budMax;
  if (budMin.value !== null && budMax.value !== null && budMin.value > budMax.value) return { ok: false, error: "Budget minimum is more than the maximum." };

  const notice = wholeNumber(raw, "noticeMaxDays", "Notice period limit", 365);
  if (!notice.ok) return notice;

  const deadline = text(raw, "deadline");
  if (deadline !== "" && !isRealDate(deadline)) return { ok: false, error: "The deadline is not a valid date." };

  const location = text(raw, "location").slice(0, 120);
  const department = text(raw, "department").slice(0, 80);
  const notes = text(raw, "notes").slice(0, 2000);

  return {
    ok: true,
    value: {
      title,
      department: department || null,
      openings: openings.value,
      source,
      location: location || null,
      experienceMin: expMin.value,
      experienceMax: expMax.value,
      skills: parseSkills(text(raw, "skills")),
      budgetMin: budMin.value,
      budgetMax: budMax.value,
      noticeMaxDays: notice.value,
      deadline: deadline || null,
      priority: priorityText as RequisitionPriority,
      notes: notes || null,
    },
  };
}

/** "3 to 5 years", "5+ years", "up to 4 years" or null. */
export function experienceLabel(min: number | null, max: number | null): string | null {
  if (min === null && max === null) return null;
  if (min !== null && max !== null) return min === max ? `${min} years` : `${min} to ${max} years`;
  return min !== null ? `${min}+ years` : `up to ${max} years`;
}

const lakhs = (n: number): string => {
  const l = n / 100000;
  return `₹${Number.isInteger(l) ? l : l.toFixed(1)}L`;
};

/** "₹6L to ₹9L a year". Plain rupees below a lakh. */
export function budgetLabel(min: number | null, max: number | null): string | null {
  if (min === null && max === null) return null;
  const f = (n: number) => (n >= 100000 ? lakhs(n) : `₹${n.toLocaleString("en-IN")}`);
  if (min !== null && max !== null) return min === max ? `${f(min)} a year` : `${f(min)} to ${f(max)} a year`;
  return min !== null ? `from ${f(min)} a year` : `up to ${f(max!)} a year`;
}

export interface DetailsLike {
  title: string;
  department?: string | null;
  openings: number;
  source: RequisitionSource;
  location: string | null;
  experienceMin: number | null;
  experienceMax: number | null;
  skills: string[];
  budgetMin: number | null;
  budgetMax: number | null;
  noticeMaxDays: number | null;
  /** A stored deadline (UTC midnight) or the typed "YYYY-MM-DD"; both are compared as a calendar date. */
  deadline: Date | string | null;
  priority: RequisitionPriority;
  notes: string | null;
}

const dateKey = (d: Date | string | null): string | null => (d === null ? null : typeof d === "string" ? d : d.toISOString().slice(0, 10));

/** Names of the details that differ, for the history line "Changed: deadline, priority". Empty when nothing changed. */
export function changedFields(before: DetailsLike, after: DetailsLike): string[] {
  const same = (a: unknown, b: unknown) => a === b;
  const checks: Array<[string, boolean]> = [
    ["role", same(before.title, after.title)],
    ["department", same(before.department ?? null, after.department ?? null)],
    ["openings", same(before.openings, after.openings)],
    ["source", same(before.source, after.source)],
    ["location", same(before.location, after.location)],
    ["experience", same(before.experienceMin, after.experienceMin) && same(before.experienceMax, after.experienceMax)],
    ["skills", before.skills.join("\n") === after.skills.join("\n")],
    ["budget", same(before.budgetMin, after.budgetMin) && same(before.budgetMax, after.budgetMax)],
    ["notice period limit", same(before.noticeMaxDays, after.noticeMaxDays)],
    ["deadline", same(dateKey(before.deadline), dateKey(after.deadline))],
    ["priority", same(before.priority, after.priority)],
    ["notes", same(before.notes, after.notes)],
  ];
  return checks.filter(([, equal]) => !equal).map(([name]) => name);
}
