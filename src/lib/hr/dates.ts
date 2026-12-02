// Calendar-date helpers for HR. Dates are stored as UTC midnight of the calendar date (like task due dates).
const DAY = 86_400_000;

export const utcDate = (y: number, m: number, d: number): Date => new Date(Date.UTC(y, m - 1, d));

/** "2026-12-05" or "05/12/2026" or "05-12-2026" -> UTC midnight. null = empty, "invalid" = not a real date. */
export function parseDateInput(raw: string | null | undefined): Date | null | "invalid" {
  const v = (raw ?? "").trim();
  if (!v) return null;
  let y: number, m: number, d: number;
  let hit = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v);
  if (hit) { y = +hit[1]!; m = +hit[2]!; d = +hit[3]!; }
  else if ((hit = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(v))) { d = +hit[1]!; m = +hit[2]!; y = +hit[3]!; }
  else return "invalid";
  const out = utcDate(y, m, d);
  if (out.getUTCFullYear() !== y || out.getUTCMonth() !== m - 1 || out.getUTCDate() !== d || y < 1900 || y > 2200) return "invalid";
  return out;
}

export const isoDate = (d: Date): string => d.toISOString().slice(0, 10);

export const addDaysUtc = (d: Date, n: number): Date => new Date(d.getTime() + n * DAY);

/** Adds calendar months, clamping the day (31 Aug + 6 months = 28/29 Feb). */
export function addMonthsUtc(d: Date, n: number): Date {
  const total = d.getUTCFullYear() * 12 + d.getUTCMonth() + n;
  const y = Math.floor(total / 12), m = total % 12;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), last)));
}

export const daysBetween = (from: Date, to: Date): number => Math.round((to.getTime() - from.getTime()) / DAY);

/** Whole years and leftover months between two dates (from <= to). */
export function yearsMonthsBetween(from: Date, to: Date): { years: number; months: number; days: number } {
  let months = (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + (to.getUTCMonth() - from.getUTCMonth());
  if (addMonthsUtc(from, months).getTime() > to.getTime()) months--;
  months = Math.max(months, 0);
  return { years: Math.floor(months / 12), months: months % 12, days: Math.max(daysBetween(addMonthsUtc(from, months), to), 0) };
}

/** The next time `d`'s month and day come round on or after `today` (29 Feb falls on 28 Feb in other years). */
export function nextOccurrence(d: Date, today: Date): Date {
  const at = (y: number) => {
    const m = d.getUTCMonth(), day = d.getUTCDate();
    const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return new Date(Date.UTC(y, m, Math.min(day, last)));
  };
  let c = at(today.getUTCFullYear());
  if (c.getTime() < today.getTime()) c = at(today.getUTCFullYear() + 1);
  return c;
}

export type HrDateKind = "birthday" | "anniversary" | "probation";

export interface HrDateEvent { kind: HrDateKind; employeeId: string; name: string; on: Date; inDays: number; /** Years completed, for anniversaries. */ years?: number }

export interface EmployeeDates { id: string; name: string; dateOfBirth: Date | null; joinedOn: Date | null; probationEndsOn: Date | null; status: string }

/** Birthdays, work anniversaries (1 year and up) and probation ends falling within the next `withinDays` days. */
export function upcomingHrDates(list: EmployeeDates[], today: Date, withinDays: number): HrDateEvent[] {
  const out: HrDateEvent[] = [];
  for (const e of list) {
    if (e.status === "EXITED") continue;
    const push = (kind: HrDateKind, on: Date, extra: Partial<HrDateEvent> = {}) => {
      const inDays = daysBetween(today, on);
      if (inDays >= 0 && inDays <= withinDays) out.push({ kind, employeeId: e.id, name: e.name, on, inDays, ...extra });
    };
    if (e.dateOfBirth) push("birthday", nextOccurrence(e.dateOfBirth, today));
    if (e.joinedOn) {
      const on = nextOccurrence(e.joinedOn, today);
      const years = on.getUTCFullYear() - e.joinedOn.getUTCFullYear();
      if (years >= 1) push("anniversary", on, { years });
    }
    if (e.probationEndsOn) push("probation", e.probationEndsOn);
  }
  return out.sort((a, b) => a.inDays - b.inDays || a.name.localeCompare(b.name));
}
