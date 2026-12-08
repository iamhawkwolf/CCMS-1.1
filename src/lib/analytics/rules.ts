// Analytics (T23), pure: date ranges, the hiring funnel, time to fill, requisition ageing, money per client and HR numbers.
// The database side is in service.ts; everything here takes plain values so it can be tested without one.
import { addDays, istToday } from "@/lib/time";
import { STAGE_LABEL, type Stage } from "@/lib/requisition/stages";

const DAY = 86_400_000;

// ---- date range --------------------------------------------------------------------------------------------------

export const RANGE_KEYS = ["30d", "90d", "month", "fy", "12m", "custom"] as const;
export type RangeKey = (typeof RANGE_KEYS)[number];
export const RANGE_LABEL: Record<RangeKey, string> = { "30d": "Last 30 days", "90d": "Last 90 days", month: "This month", fy: "This financial year", "12m": "Last 12 months", custom: "Pick dates" };
export const isRangeKey = (v: string): v is RangeKey => (RANGE_KEYS as readonly string[]).includes(v);

/** `from` is the first day, `to` the first day AFTER the range, both UTC midnight of an Indian calendar day. */
export interface Range { key: RangeKey; from: Date; to: Date; label: string }

const parseDay = (v: string | null | undefined): Date | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((v ?? "").trim());
  if (!m) return null;
  const d = new Date(`${m[0]}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== m[0] ? null : d;
};
const dayText = (d: Date): string => d.toISOString().slice(0, 10);
const shown = (d: Date): string => d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** The range a person asked for. Anything unreadable falls back to the last 90 days. A custom range is capped at five years. */
export function resolveRange(key: string | null | undefined, fromText: string | null | undefined, toText: string | null | undefined, now: Date): Range {
  const today = istToday(now);
  const tomorrow = addDays(today, 1);
  let k: RangeKey = key && isRangeKey(key) ? key : "90d";
  let from: Date, to: Date = tomorrow;
  if (k === "30d") from = addDays(today, -29);
  else if (k === "month") from = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  else if (k === "fy") from = new Date(Date.UTC(today.getUTCMonth() >= 3 ? today.getUTCFullYear() : today.getUTCFullYear() - 1, 3, 1));
  else if (k === "12m") from = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 11, 1));
  else if (k === "custom") {
    const f = parseDay(fromText), t = parseDay(toText);
    if (!f || !t || t.getTime() < f.getTime() || t.getTime() - f.getTime() > 5 * 366 * DAY) { k = "90d"; from = addDays(today, -89); }
    else { from = f; to = addDays(t, 1); }
  } else from = addDays(today, -89);
  return { key: k, from, to, label: `${shown(from)} to ${shown(addDays(to, -1))}` };
}

export const rangeQuery = (r: Range): string => (r.key === "custom" ? `range=custom&from=${dayText(r.from)}&to=${dayText(addDays(r.to, -1))}` : `range=${r.key}`);

/** Month starts ("2026-07") that the range touches, oldest first, for charts by month. */
export function monthsIn(r: Range): string[] {
  const out: string[] = [];
  let y = r.from.getUTCFullYear(), m = r.from.getUTCMonth();
  const last = addDays(r.to, -1);
  while (y < last.getUTCFullYear() || (y === last.getUTCFullYear() && m <= last.getUTCMonth())) {
    out.push(`${y}-${String(m + 1).padStart(2, "0")}`);
    if (++m > 11) { m = 0; y++; }
    if (out.length >= 60) break;
  }
  return out;
}
export const monthName = (ym: string): string => { const d = new Date(`${ym}-01T00:00:00Z`); return d.toLocaleDateString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" }); };

// ---- numbers ---------------------------------------------------------------------------------------------------------

export const pct = (n: number, d: number): number | null => (d <= 0 ? null : Math.round((n / d) * 100));
export const pctText = (v: number | null): string => (v === null ? "-" : `${v}%`);
export const rupeesOf = (paise: number): number => Math.round(paise) / 100;
export const hoursOf = (minutes: number): number => Math.round((minutes / 60) * 10) / 10;

export function median(xs: readonly number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : Math.round(((s[mid - 1]! + s[mid]!) / 2) * 10) / 10;
}
export const average = (xs: readonly number[]): number | null => (xs.length === 0 ? null : Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10);

// ---- hiring funnel (T23.2) ---------------------------------------------------------------------------------------

export const FUNNEL: readonly Stage[] = ["SUBMITTED", "SHORTLISTED", "INTERVIEW_SCHEDULED", "OFFERED", "JOINED"];

/** How far a profile got along the funnel (0 = submitted ... 4 = joined), from where it is now and every stage it has been in. */
export function furthestStep(current: Stage, history: readonly Stage[]): number {
  let best = 0;
  for (const s of [current, ...history]) { const i = FUNNEL.indexOf(s); if (i > best) best = i; }
  return best;
}

export interface FunnelRow { stage: Stage; label: string; count: number; /** Of those who reached the step before. */ stepPct: number | null; /** Of everyone submitted. */ overallPct: number | null }
export interface Funnel { rows: FunnelRow[]; rejected: number; total: number }

/** Cumulative: a profile counts at every step up to the furthest one it reached, so the numbers only ever fall. */
export function funnelOf(profiles: ReadonlyArray<{ stage: Stage; history: readonly Stage[] }>): Funnel {
  const counts = FUNNEL.map(() => 0);
  for (const p of profiles) { const f = furthestStep(p.stage, p.history); for (let i = 0; i <= f; i++) counts[i]!++; }
  const rows = FUNNEL.map((stage, i): FunnelRow => ({ stage, label: STAGE_LABEL[stage], count: counts[i]!, stepPct: i === 0 ? null : pct(counts[i]!, counts[i - 1]!), overallPct: pct(counts[i]!, counts[0]!) }));
  return { rows, rejected: profiles.filter((p) => p.stage === "REJECTED").length, total: profiles.length };
}

// ---- time to fill and requisition ageing (T23.1) ---------------------------------------------------------------------

export interface FillInput { id: string; title: string; createdAt: Date; /** When the first candidate joined, if one has. */ firstJoinedAt: Date | null }
export interface FillSummary { filled: number; average: number | null; median: number | null; fastest: number | null; slowest: number | null; days: number[] }

export const daysToFill = (createdAt: Date, joinedAt: Date): number => Math.max(0, Math.round((joinedAt.getTime() - createdAt.getTime()) / DAY));

export function fillSummary(reqs: readonly FillInput[]): FillSummary {
  const days = reqs.filter((r) => r.firstJoinedAt).map((r) => daysToFill(r.createdAt, r.firstJoinedAt!));
  return { filled: days.length, average: average(days), median: median(days), fastest: days.length ? Math.min(...days) : null, slowest: days.length ? Math.max(...days) : null, days };
}

export const REQ_AGE_BUCKETS = ["D0_15", "D16_30", "D31_60", "D60_PLUS"] as const;
export type ReqAgeBucket = (typeof REQ_AGE_BUCKETS)[number];
export const REQ_AGE_LABEL: Record<ReqAgeBucket, string> = { D0_15: "0 to 15 days", D16_30: "16 to 30 days", D31_60: "31 to 60 days", D60_PLUS: "Over 60 days" };

export function reqAgeBucket(createdAt: Date, today: Date): ReqAgeBucket {
  const age = Math.floor((today.getTime() - createdAt.getTime()) / DAY);
  return age <= 15 ? "D0_15" : age <= 30 ? "D16_30" : age <= 60 ? "D31_60" : "D60_PLUS";
}
export function reqAgeing(openCreated: readonly Date[], today: Date): Record<ReqAgeBucket, number> {
  const out: Record<ReqAgeBucket, number> = { D0_15: 0, D16_30: 0, D31_60: 0, D60_PLUS: 0 };
  for (const d of openCreated) out[reqAgeBucket(d, today)]++;
  return out;
}

// ---- who gets candidates through (T23.3) ---------------------------------------------------------------------------

export interface PersonRow { key: string; label: string; submitted: number; interviewed: number; offered: number; placed: number; placedPct: number | null }

/** One row per key (a recruiter, or where the requisition came from). Counts are cumulative like the funnel. */
export function performanceBy(profiles: ReadonlyArray<{ key: string; label: string; stage: Stage; history: readonly Stage[] }>): PersonRow[] {
  const map = new Map<string, PersonRow>();
  for (const p of profiles) {
    const r = map.get(p.key) ?? { key: p.key, label: p.label, submitted: 0, interviewed: 0, offered: 0, placed: 0, placedPct: null };
    const f = furthestStep(p.stage, p.history);
    r.submitted++;
    if (f >= 2) r.interviewed++;
    if (f >= 3) r.offered++;
    if (f >= 4) r.placed++;
    map.set(p.key, r);
  }
  return [...map.values()].map((r) => ({ ...r, placedPct: pct(r.placed, r.submitted) })).sort((a, b) => b.placed - a.placed || b.submitted - a.submitted || a.label.localeCompare(b.label));
}

// ---- money (T23.4, T23.5) --------------------------------------------------------------------------------------------

export interface MoneyRow { clientId: string; client: string; invoicedPaise: number; collectedPaise: number; outstandingPaise: number; overduePaise: number; overdueCount: number }

export function moneyByClient(
  clients: ReadonlyArray<{ id: string; name: string }>,
  invoices: ReadonlyArray<{ clientId: string; status: string; issueDate: Date; dueDate: Date; subtotalPaise: number; balancePaise: number }>,
  payments: ReadonlyArray<{ clientId: string; amountPaise: number; paidAt: Date }>,
  range: Pick<Range, "from" | "to">,
  today: Date,
): MoneyRow[] {
  const rows = new Map(clients.map((c): [string, MoneyRow] => [c.id, { clientId: c.id, client: c.name, invoicedPaise: 0, collectedPaise: 0, outstandingPaise: 0, overduePaise: 0, overdueCount: 0 }]));
  const inRange = (d: Date) => d.getTime() >= range.from.getTime() && d.getTime() < range.to.getTime();
  for (const i of invoices) {
    const r = rows.get(i.clientId);
    if (!r || i.status === "DRAFT" || i.status === "VOID") continue;
    if (inRange(i.issueDate)) r.invoicedPaise += i.subtotalPaise;
    if (i.status === "SENT" || i.status === "PARTIALLY_PAID") {
      r.outstandingPaise += i.balancePaise;
      if (i.dueDate.getTime() < today.getTime() && i.balancePaise > 0) { r.overduePaise += i.balancePaise; r.overdueCount++; }
    }
  }
  for (const p of payments) { const r = rows.get(p.clientId); if (r && inRange(p.paidAt)) r.collectedPaise += p.amountPaise; }
  return [...rows.values()].sort((a, b) => b.invoicedPaise - a.invoicedPaise || b.outstandingPaise - a.outstandingPaise || a.client.localeCompare(b.client));
}

export interface ProfitRow { clientId: string; client: string; revenuePaise: number; minutes: number; billableMinutes: number; /** Revenue (before GST) per tracked hour, in paise. Null when no time was tracked. */ perHourPaise: number | null; budgetMinutes: number | null }

export function profitability(
  clients: ReadonlyArray<{ id: string; name: string; timeBudgetMinutes: number | null }>,
  revenueByClient: ReadonlyMap<string, number>,
  minutesByClient: ReadonlyMap<string, { minutes: number; billable: number }>,
): ProfitRow[] {
  return clients.map((c): ProfitRow => {
    const revenuePaise = revenueByClient.get(c.id) ?? 0;
    const t = minutesByClient.get(c.id) ?? { minutes: 0, billable: 0 };
    return { clientId: c.id, client: c.name, revenuePaise, minutes: t.minutes, billableMinutes: t.billable, perHourPaise: t.minutes > 0 ? Math.round(revenuePaise / (t.minutes / 60)) : null, budgetMinutes: c.timeBudgetMinutes };
  }).sort((a, b) => b.revenuePaise - a.revenuePaise || a.client.localeCompare(b.client));
}

// ---- HR (T23.7) --------------------------------------------------------------------------------------------------------

export interface HrNumbers { headcountNow: number; headcountStart: number; joiners: number; leavers: number; /** Leavers as a share of average headcount over the range. */ attritionPct: number | null }

export function hrNumbers(emps: ReadonlyArray<{ joinedOn: Date | null; exitedOn: Date | null }>, range: Pick<Range, "from" | "to">): HrNumbers {
  const t = (d: Date | null) => (d ? d.getTime() : null);
  const from = range.from.getTime(), to = range.to.getTime();
  const onAt = (at: number) => emps.filter((e) => (t(e.joinedOn) === null || t(e.joinedOn)! < at) && (t(e.exitedOn) === null || t(e.exitedOn)! >= at)).length;
  const headcountStart = onAt(from), headcountNow = onAt(to);
  const joiners = emps.filter((e) => t(e.joinedOn) !== null && t(e.joinedOn)! >= from && t(e.joinedOn)! < to).length;
  const leavers = emps.filter((e) => t(e.exitedOn) !== null && t(e.exitedOn)! >= from && t(e.exitedOn)! < to).length;
  const avg = (headcountStart + headcountNow) / 2;
  return { headcountNow, headcountStart, joiners, leavers, attritionPct: avg > 0 ? Math.round((leavers / avg) * 1000) / 10 : null };
}

export interface LeaveRow { label: string; days: number; requests: number }

/** Approved leave days by leave type, biggest first. */
export function leaveByType(reqs: ReadonlyArray<{ type: string; days: number }>): LeaveRow[] {
  const m = new Map<string, LeaveRow>();
  for (const r of reqs) { const x = m.get(r.type) ?? { label: r.type, days: 0, requests: 0 }; x.days += r.days; x.requests++; m.set(r.type, x); }
  return [...m.values()].map((r) => ({ ...r, days: Math.round(r.days * 100) / 100 })).sort((a, b) => b.days - a.days || a.label.localeCompare(b.label));
}

/** Approved leave days that start in each month of the range, for the pattern over the year. */
export function leaveByMonth(reqs: ReadonlyArray<{ from: Date; days: number }>, months: readonly string[]): number[] {
  const out = months.map(() => 0);
  for (const r of reqs) { const i = months.indexOf(r.from.toISOString().slice(0, 7)); if (i >= 0) out[i]! += r.days; }
  return out.map((v) => Math.round(v * 100) / 100);
}

/** Leave days by weekday of the first day (Mon..Sun), which shows the pull towards Mondays and Fridays. */
export function leaveByWeekday(reqs: ReadonlyArray<{ from: Date }>): number[] {
  const out = [0, 0, 0, 0, 0, 0, 0];
  for (const r of reqs) out[(r.from.getUTCDay() + 6) % 7]!++;
  return out;
}
export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

// ---- sheets for export (T23.8) ---------------------------------------------------------------------------------------

export const SECTIONS = ["hiring", "business", "compliance", "hr"] as const;
export type Section = (typeof SECTIONS)[number];
export const isSection = (v: string): v is Section => (SECTIONS as readonly string[]).includes(v);
export const SECTION_LABEL: Record<Section, string> = { hiring: "Hiring", business: "Business", compliance: "Compliance", hr: "HR" };
export const analyticsFileName = (section: Section, day: string): string => `analytics-${section}-${day}.csv`;
