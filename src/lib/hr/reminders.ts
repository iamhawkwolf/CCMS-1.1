// What to tell staff about an employee's coming dates, and when. Pure: the daily job calls this and queues the result.
import type { HrDateEvent } from "./dates";

export const PROBATION_MILESTONES = [7, 1, 0] as const;

export interface HrReminder { /** Same key = same reminder, so a job that runs every hour never repeats it. */ key: string; title: string; body: string }

const iso = (d: Date) => d.toISOString().slice(0, 10);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/**
 * Birthdays and anniversaries are announced on the day. A probation end is announced 7 days before, the day
 * before and on the day; if the job missed a day it catches up with the nearest milestone that has passed.
 */
export function reminderFor(ev: HrDateEvent, clientName: string): HrReminder | null {
  if (ev.kind === "birthday") return ev.inDays === 0 ? { key: `hr:birthday:${ev.employeeId}:${iso(ev.on)}`, title: `Birthday today: ${ev.name}`, body: clientName } : null;
  if (ev.kind === "anniversary") return ev.inDays === 0 ? { key: `hr:anniversary:${ev.employeeId}:${iso(ev.on)}`, title: `Work anniversary today: ${ev.name}, ${plural(ev.years ?? 1, "year")}`, body: clientName } : null;
  const m = [...PROBATION_MILESTONES].reverse().find((x) => ev.inDays <= x); // smallest milestone not yet passed
  if (m === undefined) return null;
  const when = ev.inDays === 0 ? "today" : ev.inDays === 1 ? "tomorrow" : `in ${ev.inDays} days`;
  return { key: `hr:probation:${ev.employeeId}:${iso(ev.on)}:${m}`, title: `Probation ends ${when}: ${ev.name}`, body: `${clientName}. Time for the confirmation review.` };
}
