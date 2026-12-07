// Time tracking rules (T21), pure: reading and showing durations, the week grid for a timesheet, budgets and the per-client
// roll-up. The database side is in service.ts. All days are Indian calendar days (IST), like the rest of the product.
import { istDateKey } from "@/lib/time";

const IST_MS = 330 * 60 * 1000;
const DAY_MS = 86_400_000;

export const MAX_ENTRY_MINUTES = 24 * 60;
/** A timer left running longer than this is cut off when it is stopped, and says so in its note. */
export const MAX_TIMER_MINUTES = 12 * 60;
/** From this share of a budget the person is warned. */
export const BUDGET_WARN_AT = 0.8;
export const MAX_NOTE = 300;
export const MIN_REASON = 5;

export const SOURCES = ["TIMER", "MANUAL"] as const;
export type EntrySource = (typeof SOURCES)[number];

/** "1h 30m", "45m", "2h". */
export function formatMinutes(m: number): string {
  const n = Math.max(0, Math.round(m));
  const h = Math.floor(n / 60), r = n % 60;
  return h === 0 ? `${r}m` : r === 0 ? `${h}h` : `${h}h ${r}m`;
}

/** Hours with two decimals, the way an invoice line shows them: 90 minutes is "1.50". */
export const formatHours = (m: number): string => (Math.max(0, m) / 60).toFixed(2);

/**
 * Reads a time a person typed: "1h 30m", "90m", "1:30", "1.5h", "2h", or a bare number, which is hours ("1.5" is an hour and a half).
 * Null when it is not a time, zero, or over a day.
 */
export function parseDuration(text: string, max: number = MAX_ENTRY_MINUTES): number | null {
  const t = text.trim().toLowerCase();
  if (!t) return null;
  let minutes: number | null = null;
  let m: RegExpExecArray | null;
  if ((m = /^(\d{1,2}):([0-5]\d)$/.exec(t))) minutes = Number(m[1]) * 60 + Number(m[2]);
  else if ((m = /^(?:(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?)?\s*(?:(\d+(?:\.\d+)?)\s*m(?:in(?:ute)?s?)?)?$/.exec(t)) && (m[1] || m[2])) minutes = Math.round(Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0));
  else if (/^\d+(?:\.\d+)?$/.test(t)) minutes = Math.round(Number(t) * 60);
  return minutes !== null && minutes >= 1 && minutes <= max ? minutes : null;
}

/** Whole minutes between two instants, at least one (a timer started and stopped at once still counts as a minute). */
export const elapsedMinutes = (start: Date, end: Date): number => Math.max(1, Math.round((end.getTime() - start.getTime()) / 60000));

/** What a stopped timer records: the elapsed time, cut off at the cap with a note when it was left running. */
export function timerResult(start: Date, end: Date): { minutes: number; capped: boolean } {
  const m = elapsedMinutes(start, end);
  return m > MAX_TIMER_MINUTES ? { minutes: MAX_TIMER_MINUTES, capped: true } : { minutes: m, capped: false };
}

// ---- days and weeks -----------------------------------------------------------------------------------------------

/** UTC midnight standing for the IST calendar day of `t`. */
export const istDay = (t: Date): Date => new Date(`${istDateKey(t)}T00:00:00.000Z`);

/** The Monday (as UTC midnight of the date) of the week that holds `day`. */
export function weekStartOf(day: Date): Date {
  const d = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()));
  const back = (d.getUTCDay() + 6) % 7; // Monday = 0
  return new Date(d.getTime() - back * DAY_MS);
}

export const weekDays = (start: Date): Date[] => Array.from({ length: 7 }, (_, i) => new Date(start.getTime() + i * DAY_MS));

/** The real instants a week or a month covers in India: [from, to). `day` is UTC midnight of a date. */
export const istRange = (fromDay: Date, toDayExclusive: Date): { from: Date; to: Date } => ({ from: new Date(fromDay.getTime() - IST_MS), to: new Date(toDayExclusive.getTime() - IST_MS) });
export const weekRange = (start: Date) => istRange(start, new Date(start.getTime() + 7 * DAY_MS));

/** "2026-12" into the month's first day, or null. */
export function parseMonth(key: string | undefined): Date | null {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(key ?? "");
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1)) : null;
}
export const monthKey = (d: Date): string => d.toISOString().slice(0, 7);
export const monthRange = (first: Date) => istRange(first, new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 1)));
export const addMonths = (first: Date, n: number): Date => new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + n, 1));

// ---- the weekly timesheet -----------------------------------------------------------------------------------------

export interface EntryLite { taskId: string; taskTitle: string; clientName: string; startedAt: Date; minutes: number; billable: boolean }
export interface GridRow { taskId: string; title: string; client: string; perDay: number[]; total: number }
export interface Grid { rows: GridRow[]; dayTotals: number[]; total: number; billable: number }

/** One row per task, one column per day of the week (by the day the work started). Entries outside the week are ignored. */
export function timesheetGrid(entries: readonly EntryLite[], weekStart: Date): Grid {
  const keys = weekDays(weekStart).map((d) => d.toISOString().slice(0, 10));
  const rows = new Map<string, GridRow>();
  const dayTotals = keys.map(() => 0);
  let total = 0, billable = 0;
  for (const e of entries) {
    const i = keys.indexOf(istDateKey(e.startedAt));
    if (i < 0) continue;
    const row = rows.get(e.taskId) ?? { taskId: e.taskId, title: e.taskTitle, client: e.clientName, perDay: keys.map(() => 0), total: 0 };
    row.perDay[i]! += e.minutes; row.total += e.minutes;
    rows.set(e.taskId, row);
    dayTotals[i]! += e.minutes; total += e.minutes;
    if (e.billable) billable += e.minutes;
  }
  return { rows: [...rows.values()].sort((a, b) => a.client.localeCompare(b.client) || a.title.localeCompare(b.title)), dayTotals, total, billable };
}

// ---- budgets ------------------------------------------------------------------------------------------------------

export interface BudgetStatus { used: number; budget: number; pct: number; remaining: number; level: "ok" | "near" | "over" }

/** Where tracked time stands against a budget. Null when there is no budget. */
export function budgetStatus(used: number, budget: number | null | undefined): BudgetStatus | null {
  if (!budget || budget <= 0) return null;
  const pct = Math.round((used / budget) * 100);
  return { used, budget, pct, remaining: budget - used, level: used > budget ? "over" : used >= budget * BUDGET_WARN_AT ? "near" : "ok" };
}

export function budgetWords(s: BudgetStatus, what: string): string {
  return s.level === "over" ? `${what}: ${formatMinutes(s.used - s.budget)} over the ${formatMinutes(s.budget)} budget (${s.pct}%)`
    : s.level === "near" ? `${what}: ${s.pct}% of the ${formatMinutes(s.budget)} budget used, ${formatMinutes(s.remaining)} left`
    : `${what}: ${formatMinutes(s.used)} of ${formatMinutes(s.budget)} (${s.pct}%)`;
}

/** Hours typed as "40", "40h" or "40:30" for a budget. Blank clears it (null). Undefined = not a valid budget. */
export function parseBudget(text: string): number | null | undefined {
  if (!text.trim()) return null;
  const m = parseDuration(text, 10_000 * 60);
  return m === null ? undefined : m;
}

// ---- per-client report --------------------------------------------------------------------------------------------

export interface ReportEntry { clientId: string; clientName: string; taskId: string; taskTitle: string; userName: string; minutes: number; billable: boolean; invoiceId?: string | null }
export interface ClientTimeRow { clientId: string; client: string; total: number; billable: number; nonBillable: number; unbilled: number; tasks: Array<{ taskId: string; title: string; total: number; billable: number }>; people: Array<{ name: string; minutes: number }> }

/** Time by client with the split that matters for billing: billable, non-billable, and billable not yet put on an invoice. */
export function clientReport(entries: readonly ReportEntry[]): ClientTimeRow[] {
  const map = new Map<string, ClientTimeRow>();
  for (const e of entries) {
    const row = map.get(e.clientId) ?? { clientId: e.clientId, client: e.clientName, total: 0, billable: 0, nonBillable: 0, unbilled: 0, tasks: [], people: [] };
    row.total += e.minutes;
    if (e.billable) { row.billable += e.minutes; if (!e.invoiceId) row.unbilled += e.minutes; } else row.nonBillable += e.minutes;
    let t = row.tasks.find((x) => x.taskId === e.taskId);
    if (!t) { t = { taskId: e.taskId, title: e.taskTitle, total: 0, billable: 0 }; row.tasks.push(t); }
    t.total += e.minutes; if (e.billable) t.billable += e.minutes;
    const p = row.people.find((x) => x.name === e.userName);
    if (p) p.minutes += e.minutes; else row.people.push({ name: e.userName, minutes: e.minutes });
    map.set(e.clientId, row);
  }
  const rows = [...map.values()];
  for (const r of rows) { r.tasks.sort((a, b) => b.total - a.total); r.people.sort((a, b) => b.minutes - a.minutes); }
  return rows.sort((a, b) => b.total - a.total || a.client.localeCompare(b.client));
}

/** Money for billable minutes at an hourly rate in paise: 90 minutes at 80,000 paise an hour is 120,000. */
export const hourlyAmountPaise = (minutes: number, ratePaise: number): number => Math.round((minutes * ratePaise) / 60);

// ---- who may change an entry ---------------------------------------------------------------------------------------

export const canChangeEntry = (role: string, ownerId: string, userId: string): boolean => role === "ADMIN" || ownerId === userId;

export function validateEdit(i: { minutes: number | null; reason: string; note: string }): string | null {
  if (i.minutes === null) return "Enter the time like 1h 30m, 1:30 or 1.5 (hours)";
  if (i.reason.trim().length < MIN_REASON) return `Say why the time is being changed (at least ${MIN_REASON} characters)`;
  if (i.note.length > MAX_NOTE) return `Keep the note under ${MAX_NOTE} characters`;
  return null;
}
