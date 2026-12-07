// Filed on time or late, per client and per month (T20.4), and which states the rule library covers (T20.8). Pure.
import { daysBetween } from "@/lib/hr/dates";
import { ALL_STATES, FILING_KINDS, PT_NOT_LEVIED, codeOf, type ComplianceKind, type ComplianceRule } from "./rules";

export type Outcome = "on_time" | "late" | "open" | "overdue";

export interface FilingLike { status: string; dueDate: Date; filedOn: Date | null; completedAt: Date | null }

const IST_MS = 330 * 60_000;
/** UTC midnight of the calendar day (in India) a moment falls on. */
const istDay = (d: Date): Date => { const s = new Date(d.getTime() + IST_MS); return new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth(), s.getUTCDate())); };

/** The day a finished filing counts as filed: the date given when it was marked filed, else the day it was ticked off. */
export const filedDay = (t: Pick<FilingLike, "filedOn" | "completedAt">): Date | null => t.filedOn ?? (t.completedAt ? istDay(t.completedAt) : null);

export function outcomeOf(t: FilingLike, today: Date): { outcome: Outcome; daysLate: number } {
  if (t.status === "DONE") {
    const filed = filedDay(t);
    const late = filed ? daysBetween(t.dueDate, filed) : 0;
    return late > 0 ? { outcome: "late", daysLate: late } : { outcome: "on_time", daysLate: 0 };
  }
  const over = daysBetween(t.dueDate, today);
  return over > 0 ? { outcome: "overdue", daysLate: over } : { outcome: "open", daysLate: 0 };
}

export interface Tally { onTime: number; late: number; overdue: number; open: number }
export const emptyTally = (): Tally => ({ onTime: 0, late: 0, overdue: 0, open: 0 });
export function add(t: Tally, o: Outcome): void {
  if (o === "on_time") t.onTime++; else if (o === "late") t.late++; else if (o === "overdue") t.overdue++; else t.open++;
}
/** Share of filings that are decided (filed or overdue) that were on time, as a whole percent. Null when none are decided yet. */
export function onTimeRate(t: Tally): number | null {
  const decided = t.onTime + t.late + t.overdue;
  return decided === 0 ? null : Math.round((t.onTime / decided) * 100);
}

export const monthOf = (d: Date): string => d.toISOString().slice(0, 7);

/** The last `n` months ending at `today`'s month, oldest first: ["2026-07", ..., "2026-12"]. */
export function lastMonths(today: Date, n: number): string[] {
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) out.push(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - i, 1)).toISOString().slice(0, 7));
  return out;
}

// ---- coverage -----------------------------------------------------------------------------------------------------

export type Cover = "checked" | "covered" | "not_levied" | "missing";
export interface StateCoverage { code: string; name: string; pt: Cover; lwf: Cover; /** Not a state-specific kind: always from the all-states rules. */ central: boolean; status: "covered" | "partial" | "none" }

function coverOf(rules: readonly ComplianceRule[], kind: ComplianceKind, state: string, now: Date): Cover {
  const mine = rules.filter((r) => r.kind === kind && r.state === state && (!r.effectiveFrom || r.effectiveFrom.getTime() <= now.getTime() + 366 * 86_400_000));
  if (mine.length === 0) return kind === "PT" && PT_NOT_LEVIED.includes(state) ? "not_levied" : "missing";
  // "checked" = the version in force today has been signed off by the platform owner.
  const inForce = [...mine].sort((a, b) => (b.effectiveFrom?.getTime() ?? 0) - (a.effectiveFrom?.getTime() ?? 0)).find((r) => !r.effectiveFrom || r.effectiveFrom.getTime() <= now.getTime()) ?? mine[0]!;
  return inForce.verified ? "checked" : "covered";
}

const ORDER: Record<StateCoverage["status"], number> = { covered: 0, partial: 1, none: 2 };

/** For every state and territory: do we have a Professional Tax rule and a Labour Welfare Fund rule, and has anyone checked it? */
export function coverage(rules: readonly ComplianceRule[], now: Date): StateCoverage[] {
  const central = FILING_KINDS.filter((k) => k === "PF" || k === "ESI" || k === "TDS").every((k) => rules.some((r) => r.kind === k && r.state === "*"));
  return Object.entries(ALL_STATES).map(([code, name]) => {
    const pt = coverOf(rules, "PT", code, now);
    const lwf = coverOf(rules, "LWF", code, now);
    const ptOk = pt !== "missing";
    const status: StateCoverage["status"] = central && ptOk && lwf !== "missing" ? "covered" : central && ptOk ? "partial" : "none";
    return { code, name, pt, lwf, central, status };
  }).sort((a, b) => ORDER[a.status] - ORDER[b.status] || a.name.localeCompare(b.name));
}

export const COVER_LABEL: Record<Cover, string> = { checked: "Checked", covered: "Covered, not yet checked", not_levied: "Not charged", missing: "Not covered" };

export const ruleKey = (r: Pick<ComplianceRule, "kind" | "code" | "state">): string => `${r.kind}|${codeOf(r)}|${r.state}`;
