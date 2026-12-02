// Leave rules, all pure (T16): the leave year, working days, entitlements and carry-forward, request checks and the
// monthly summary. Dates are UTC midnight of the calendar date. Quantities are in days, in steps of 0.5 except monthly accrual.
import { addDaysUtc, daysBetween, isoDate, parseDateInput, utcDate } from "./dates";

export const round2 = (n: number): number => Math.round(n * 100) / 100;
export const round05 = (n: number): number => Math.round(n * 2) / 2;

// ── The leave year ───────────────────────────────────────────────────────────

export interface LeaveYear { label: string; start: Date; end: Date }

/** The leave year containing `date`. startMonth 1 = January to December (label "2026"); 4 = April to March (label "2026-27"). */
export function leaveYearOf(date: Date, startMonth: number): LeaveYear {
  const sm = startMonth >= 1 && startMonth <= 12 ? Math.floor(startMonth) : 1;
  const y = date.getUTCFullYear(), m = date.getUTCMonth() + 1;
  const startYear = m >= sm ? y : y - 1;
  const start = utcDate(startYear, sm, 1);
  const end = addDaysUtc(utcDate(startYear + 1, sm, 1), -1);
  const label = sm === 1 ? String(startYear) : `${startYear}-${String((startYear + 1) % 100).padStart(2, "0")}`;
  return { label, start, end };
}

export const previousYear = (y: LeaveYear, startMonth: number): LeaveYear => leaveYearOf(addDaysUtc(y.start, -1), startMonth);

export const monthKey = (d: Date): string => isoDate(d).slice(0, 7);

// ── Weekly offs, holidays and counting days ──────────────────────────────────

/** "0" or "0,6" (0 = Sunday ... 6 = Saturday). Anything unreadable falls back to Sunday only. */
export function parseWeekOffs(csv: string | null | undefined): number[] {
  const days = (csv ?? "").split(",").map((s) => s.trim()).filter(Boolean).map(Number);
  const ok = [...new Set(days.filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))].sort();
  return ok.length && ok.length === days.length && ok.length < 7 ? ok : [0];
}

export const WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

export const isWorkingDay = (d: Date, weekOffs: readonly number[], holidays: ReadonlySet<string>): boolean => !weekOffs.includes(d.getUTCDay()) && !holidays.has(isoDate(d));

/** Working days in [from, to] after weekly offs and holidays. A half day only counts on a single working day. */
export function leaveDays(from: Date, to: Date, half: boolean, weekOffs: readonly number[], holidays: ReadonlySet<string>): number {
  if (to.getTime() < from.getTime()) return 0;
  const span = daysBetween(from, to);
  if (span > 400) return 0;
  let n = 0;
  for (let i = 0; i <= span; i++) if (isWorkingDay(addDaysUtc(from, i), weekOffs, holidays)) n++;
  return half ? (span === 0 && n === 1 ? 0.5 : 0) : n;
}

export const rangesOverlap = (a: { from: Date; to: Date }, b: { from: Date; to: Date }): boolean => a.from.getTime() <= b.to.getTime() && b.from.getTime() <= a.to.getTime();

// ── Leave types ──────────────────────────────────────────────────────────────

export type Accrual = "UPFRONT" | "MONTHLY";
export const ACCRUAL_LABEL: Record<Accrual, string> = { UPFRONT: "All at the start of the year", MONTHLY: "A twelfth each month" };

export interface LeaveTypeRules { annualDays: number; accrual: Accrual; carryForwardMax: number; maxBalance: number | null; paid: boolean }

export interface LeaveTypeInput { code: string; name: string; annualDays: number; accrual: Accrual; carryForwardMax: number; maxBalance: number | null; paid: boolean }

export function parseLeaveType(raw: Record<string, string>): { ok: true; data: LeaveTypeInput } | { ok: false; error: string } {
  const code = (raw.code ?? "").trim().toUpperCase();
  if (!/^[A-Z0-9]{1,6}$/.test(code)) return { ok: false, error: "The short code is 1 to 6 letters or digits, like CL or EL" };
  const name = (raw.name ?? "").replace(/\s+/g, " ").trim();
  if (name.length < 2 || name.length > 40) return { ok: false, error: "Give the leave a name of 2 to 40 characters" };
  const num = (v: string | undefined, def: number): number => (v === undefined || v.trim() === "" ? def : Number(v));
  const annualDays = num(raw.annualDays, 0), carry = num(raw.carryForwardMax, 0);
  if (!Number.isFinite(annualDays) || annualDays < 0 || annualDays > 365 || round05(annualDays) !== annualDays) return { ok: false, error: "Days per year is a number from 0 to 365, in steps of half a day" };
  if (!Number.isFinite(carry) || carry < 0 || carry > 365) return { ok: false, error: "Carry forward is a number of days from 0 to 365" };
  let maxBalance: number | null = null;
  if ((raw.maxBalance ?? "").trim() !== "") {
    maxBalance = Number(raw.maxBalance);
    if (!Number.isFinite(maxBalance) || maxBalance < 0 || maxBalance > 1000) return { ok: false, error: "The balance cap is a number of days, or leave it empty for no cap" };
  }
  const accrual: Accrual = raw.accrual === "MONTHLY" ? "MONTHLY" : "UPFRONT";
  const paid = raw.paid !== "off" && raw.paid !== "false" && raw.paid !== "0";
  return { ok: true, data: { code, name, annualDays, accrual, carryForwardMax: paid ? carry : 0, maxBalance: paid ? maxBalance : null, paid } };
}

// ── Entitlements: what the ledger should hold ────────────────────────────────

export type LedgerKind = "GRANT" | "ACCRUAL" | "CARRY" | "LAPSE" | "USED" | "RETURNED" | "ADJUST";
export const LEDGER_LABEL: Record<LedgerKind, string> = { GRANT: "Yearly grant", ACCRUAL: "Monthly credit", CARRY: "Carried forward", LAPSE: "Lapsed", USED: "Leave taken", RETURNED: "Leave returned", ADJUST: "Adjustment" };

export interface PlannedEntry { kind: LedgerKind; refKey: string; date: Date; days: number; note: string }

/**
 * What a leave type should have credited for one person this leave year, as ledger entries not yet recorded.
 * A person who joined part-way through gets the year pro-rated by whole months (the joining month counts).
 * Monthly credits are made on the first day of each month and stop when a balance cap is reached (a zero entry is
 * written so a later run does not credit that month after the balance has dropped).
 */
export function entitlementPlan(p: { employeeId: string; typeId: string; rules: LeaveTypeRules; joinedOn: Date | null; year: LeaveYear; today: Date; existing: ReadonlySet<string>; balance: number }): PlannedEntry[] {
  const { rules, year } = p;
  if (!rules.paid || rules.annualDays <= 0) return [];
  const base = `${p.employeeId}:${p.typeId}`;
  const joined = p.joinedOn && p.joinedOn.getTime() > year.start.getTime() ? p.joinedOn : null;
  if (p.joinedOn && p.joinedOn.getTime() > year.end.getTime()) return [];
  const out: PlannedEntry[] = [];
  let balance = p.balance;
  const put = (kind: LedgerKind, refKey: string, date: Date, want: number, note: string) => {
    if (p.existing.has(refKey)) return;
    let days = round2(want);
    if (rules.maxBalance !== null && balance + days > rules.maxBalance) { days = round2(Math.max(0, rules.maxBalance - balance)); note = `${note} (capped at ${rules.maxBalance} days)`; }
    balance = round2(balance + days);
    out.push({ kind, refKey, date, days, note });
  };
  if (rules.accrual === "UPFRONT") {
    const monthsLeft = joined ? 12 - ((joined.getUTCFullYear() - year.start.getUTCFullYear()) * 12 + joined.getUTCMonth() - year.start.getUTCMonth()) : 12;
    put("GRANT", `grant:${base}:${year.label}`, joined ?? year.start, joined ? round05((rules.annualDays * Math.max(0, Math.min(12, monthsLeft))) / 12) : rules.annualDays, joined ? `Leave year ${year.label}, from joining` : `Leave year ${year.label}`);
  } else {
    for (let i = 0; i < 12; i++) {
      const first = utcDate(year.start.getUTCFullYear(), year.start.getUTCMonth() + 1 + i, 1);
      if (first.getTime() > p.today.getTime()) break;
      const lastDay = addDaysUtc(utcDate(first.getUTCFullYear(), first.getUTCMonth() + 2, 1), -1);
      if (p.joinedOn && p.joinedOn.getTime() > lastDay.getTime()) continue;
      put("ACCRUAL", `accr:${base}:${monthKey(first)}`, first, rules.annualDays / 12, `Month ${monthKey(first)}`);
    }
  }
  return out;
}

/** At the start of a new leave year: what carries over and what lapses from the closing balance of the one before. */
export function carryPlan(p: { employeeId: string; typeId: string; rules: LeaveTypeRules; closing: number; from: LeaveYear; to: LeaveYear; existing: ReadonlySet<string> }): PlannedEntry[] {
  const base = `${p.employeeId}:${p.typeId}`;
  const carryKey = `carry:${base}:${p.to.label}`, lapseKey = `lapse:${base}:${p.from.label}`;
  if (p.existing.has(carryKey) || p.existing.has(lapseKey)) return [];
  const closing = round2(p.closing);
  if (closing <= 0 || !p.rules.paid) return [];
  const carry = round2(Math.min(closing, p.rules.carryForwardMax));
  const lapse = round2(closing - carry);
  const out: PlannedEntry[] = [];
  if (lapse > 0) out.push({ kind: "LAPSE", refKey: lapseKey, date: p.from.end, days: -lapse, note: `Not carried forward from ${p.from.label}` });
  if (carry > 0) out.push({ kind: "CARRY", refKey: carryKey, date: p.to.start, days: carry, note: `Carried forward from ${p.from.label}` });
  return out;
}

// ── Requests ─────────────────────────────────────────────────────────────────

export interface RequestInput { from: Date; to: Date; half: boolean; reason: string }

/** `maxBackDays`: how far back a request may start (HR can enter older leave than an employee's own link). */
export function parseRequest(raw: { from?: string; to?: string; half?: string; reason?: string }, today: Date, maxBackDays: number): { ok: true; data: RequestInput } | { ok: false; error: string } {
  const from = parseDateInput(raw.from), toRaw = parseDateInput(raw.to);
  if (!from || from === "invalid") return { ok: false, error: "Enter the first day of leave" };
  const to = toRaw && toRaw !== "invalid" ? toRaw : toRaw === "invalid" ? "invalid" : from;
  if (to === "invalid") return { ok: false, error: "Enter the last day as a date, or leave it empty for one day" };
  if (to.getTime() < from.getTime()) return { ok: false, error: "The last day cannot be before the first day" };
  if (daysBetween(from, to) > 90) return { ok: false, error: "A single request can cover 90 days at most" };
  if (daysBetween(from, today) > maxBackDays) return { ok: false, error: `Leave can start at most ${maxBackDays} days in the past` };
  if (daysBetween(today, from) > 400) return { ok: false, error: "That is too far ahead" };
  const half = raw.half === "on" || raw.half === "true";
  if (half && from.getTime() !== to.getTime()) return { ok: false, error: "A half day is for a single day: use the same first and last day" };
  const reason = (raw.reason ?? "").replace(/\s+/g, " ").trim();
  if (reason.length > 300) return { ok: false, error: "Keep the reason under 300 characters" };
  return { ok: true, data: { from, to, half, reason } };
}

export function balanceProblem(type: { name: string; paid: boolean }, days: number, balance: number): string | null {
  if (days <= 0) return "Those days are all weekly offs or holidays, so no leave is needed";
  if (type.paid && days > balance + 1e-9) return `${type.name}: ${days} day${days === 1 ? "" : "s"} asked, but only ${round2(Math.max(0, balance))} left`;
  return null;
}

// ── Summary and calendar ─────────────────────────────────────────────────────

export interface TakenRequest { employeeId: string; typeId: string; from: Date; to: Date; half: boolean }

/** Leave days taken inside one month, by person and leave type. Days are counted as working days within the month. */
export function monthUsage(requests: readonly TakenRequest[], monthStart: Date, weekOffs: readonly number[], holidays: ReadonlySet<string>): Map<string, Map<string, number>> {
  const monthEnd = addDaysUtc(utcDate(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 2, 1), -1);
  const out = new Map<string, Map<string, number>>();
  for (const r of requests) {
    const from = r.from.getTime() < monthStart.getTime() ? monthStart : r.from;
    const to = r.to.getTime() > monthEnd.getTime() ? monthEnd : r.to;
    if (to.getTime() < from.getTime()) continue;
    const days = r.half ? (isWorkingDay(r.from, weekOffs, holidays) ? 0.5 : 0) : leaveDays(from, to, false, weekOffs, holidays);
    if (days <= 0) continue;
    const byType = out.get(r.employeeId) ?? new Map<string, number>();
    byType.set(r.typeId, round2((byType.get(r.typeId) ?? 0) + days));
    out.set(r.employeeId, byType);
  }
  return out;
}

/** "2026-11" -> first day of that month, or null. */
export function parseMonth(v: string | undefined | null): Date | null {
  const m = /^(\d{4})-(\d{2})$/.exec((v ?? "").trim());
  if (!m || +m[2]! < 1 || +m[2]! > 12) return null;
  return utcDate(+m[1]!, +m[2]!, 1);
}

// ── Holidays ─────────────────────────────────────────────────────────────────

export interface HolidayItem { date: Date; name: string }

/** One per line: "2026-11-08 | Diwali" (a date as 2026-11-08 or 08/11/2026, then the name). */
export function parseHolidayText(text: string): { items: HolidayItem[]; errors: string[] } {
  const items: HolidayItem[] = [], errors: string[] = [];
  const seen = new Set<string>();
  text.replace(/\r\n?/g, "\n").split("\n").forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith("#")) return;
    const cut = line.search(/[|,\t]/);
    const dateText = cut === -1 ? line : line.slice(0, cut), name = cut === -1 ? "" : line.slice(cut + 1).replace(/\s+/g, " ").trim();
    const date = parseDateInput(dateText);
    if (!date || date === "invalid") { errors.push(`Line ${i + 1}: "${dateText.trim()}" is not a date (use 2026-11-08 or 08/11/2026)`); return; }
    if (name.length < 2 || name.length > 60) { errors.push(`Line ${i + 1}: the holiday needs a name of 2 to 60 characters`); return; }
    if (seen.has(isoDate(date))) { errors.push(`Line ${i + 1}: ${isoDate(date)} appears twice`); return; }
    seen.add(isoDate(date));
    items.push({ date, name });
  });
  if (items.length > 80) errors.push("Add at most 80 holidays at a time");
  return { items, errors };
}

const NATIONAL: Array<[number, number, string]> = [[1, 26, "Republic Day"], [5, 1, "May Day"], [8, 15, "Independence Day"], [10, 2, "Gandhi Jayanti"], [12, 25, "Christmas"]];
const STATE_FIXED: Record<string, Array<[number, number, string]>> = { MH: [[5, 1, "Maharashtra Day"]], GJ: [[5, 1, "Gujarat Day"]], KA: [[11, 1, "Karnataka Rajyotsava"]], TN: [[4, 14, "Tamil New Year"]] };

/**
 * A starting list of the holidays that fall on the same date every year. Festivals that move (Diwali, Holi, Eid, Pongal)
 * are not here: they change every year, so the consultant adds them from the official list for the state.
 */
export function fixedHolidays(year: number, stateCode: string | null | undefined): HolidayItem[] {
  const list = [...NATIONAL, ...(STATE_FIXED[(stateCode ?? "").toUpperCase()] ?? [])];
  const seen = new Set<string>();
  return list.filter(([m, d]) => (seen.has(`${m}-${d}`) ? false : (seen.add(`${m}-${d}`), true))).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([m, d, name]) => ({ date: utcDate(year, m, d), name }));
}

/** The set offered to a client that has none yet: the usual casual, sick and earned leave, and unpaid leave. A starting point to edit. */
export const DEFAULT_LEAVE_TYPES: readonly (LeaveTypeInput & { sortOrder: number })[] = [
  { code: "CL", name: "Casual leave", annualDays: 12, accrual: "UPFRONT", carryForwardMax: 0, maxBalance: null, paid: true, sortOrder: 0 },
  { code: "SL", name: "Sick leave", annualDays: 7, accrual: "UPFRONT", carryForwardMax: 0, maxBalance: null, paid: true, sortOrder: 1 },
  { code: "EL", name: "Earned leave", annualDays: 15, accrual: "MONTHLY", carryForwardMax: 30, maxBalance: 45, paid: true, sortOrder: 2 },
  { code: "LWP", name: "Leave without pay", annualDays: 0, accrual: "UPFRONT", carryForwardMax: 0, maxBalance: null, paid: false, sortOrder: 3 },
];

export const sumDays = (xs: readonly number[]): number => round2(xs.reduce((a, b) => a + b, 0));
