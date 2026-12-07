import { COMPLIANCE_RULES, codeOf, type ComplianceKind, type ComplianceRule, type Frequency } from "./rules";

export interface ClientRegistrations {
  id: string;
  state: string;
  pf: boolean;
  esi: boolean;
  pt: boolean;
  tds: boolean;
  lwf: boolean;
  /** Reminder-type rules the consultant has switched on for this client (T20.3). */
  bonus?: boolean;
  minWage?: boolean;
}

export interface GeneratedTask {
  kind: ComplianceKind;
  title: string;
  /** Idempotency key: same client, kind and period always yields the same key. */
  sourceKey: string;
  /** "2026-10" for monthly, "2026" for yearly, "2026-H1" for half-yearly, "2026-Q2" for quarterly. */
  period: string;
  dueDate: Date; // UTC midnight of the due day
  verified: boolean;
  /** The library version this came from, when it came from the library. */
  ruleId?: string;
  description?: string | null;
}

const has = (c: ClientRegistrations, kind: ComplianceKind): boolean =>
  ({ PF: c.pf, ESI: c.esi, PT: c.pt, TDS: c.tds, LWF: c.lwf, BONUS: !!c.bonus, MINWAGE: !!c.minWage, LICENCE: false })[kind];

/** Rule for a state wins over the "*" rule of the same kind (and code). Every version of the chosen rule is returned. */
export function rulesFor(client: ClientRegistrations, rules: readonly ComplianceRule[] = COMPLIANCE_RULES): ComplianceRule[] {
  const groups = new Map<string, ComplianceRule[]>();
  for (const r of rules) groups.set(`${r.kind}|${codeOf(r)}`, [...(groups.get(`${r.kind}|${codeOf(r)}`) ?? []), r]);
  const out: ComplianceRule[] = [];
  for (const list of groups.values()) {
    if (!has(client, list[0]!.kind)) continue;
    const specific = list.filter((r) => r.state === client.state);
    const generic = list.filter((r) => r.state === "*");
    out.push(...(specific.length ? specific : generic));
  }
  return out;
}

const utc = (y: number, m1: number, d: number): Date => new Date(Date.UTC(y, m1 - 1, d));
const lastDay = (y: number, m1: number): number => new Date(Date.UTC(y, m1, 0)).getUTCDate();
const pad = (n: number): string => String(n).padStart(2, "0");
const EPOCH = 0;

interface Due { period: string; dueDate: Date; label: string }

/** Every due date a frequency yields while walking filing months from `first` to `last` and years from `fromYear` to `toYear`. */
function dueDates(f: Frequency, first: Date, last: Date, fromYear: number, toYear: number): Due[] {
  const out: Due[] = [];
  if (f.type === "MONTHLY" || f.type === "MONTHLY_END") {
    for (let d = new Date(first); d <= last; d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))) {
      const y = d.getUTCFullYear();
      const m = d.getUTCMonth() + 1;
      const period = `${y}-${pad(m)}`;
      if (f.type === "MONTHLY") {
        const ny = m === 12 ? y + 1 : y;
        const nm = m === 12 ? 1 : m + 1;
        out.push({ period, label: period, dueDate: utc(ny, nm, Math.min(f.dayOfNextMonth, lastDay(ny, nm))) });
      } else out.push({ period, label: period, dueDate: utc(y, m, lastDay(y, m)) });
    }
  } else if (f.type === "YEARLY") {
    for (let y = fromYear; y <= toYear; y++) out.push({ period: `${y}`, label: `${y}`, dueDate: utc(y, f.month, Math.min(f.day, lastDay(y, f.month))) });
  } else {
    const tag = f.type === "HALF_YEARLY" ? "H" : "Q";
    for (let y = fromYear; y <= toYear; y++) f.due.forEach((slot, i) => out.push({ period: `${y}-${tag}${i + 1}`, label: `${y} ${tag}${i + 1}`, dueDate: utc(y, slot.month, Math.min(slot.day, lastDay(y, slot.month))) }));
  }
  return out;
}

/**
 * Tasks whose due date falls inside [from, to], both inclusive, date-only comparison in UTC.
 *
 * A rule can have several versions, each with an effective-from date. A version applies to the filings that fall due on
 * or after its date and before the next version's date, so a changed rule affects only filings still to come.
 */
export function generateComplianceTasks(client: ClientRegistrations, from: Date, to: Date, rules: readonly ComplianceRule[] = COMPLIANCE_RULES): GeneratedTask[] {
  const startMs = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate());
  const endMs = Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate());
  const inRange = (d: Date): boolean => d.getTime() >= startMs && d.getTime() <= endMs;

  // Walk filing months from two months before `from` to one month after `to`, so every due date in range is found.
  const first = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() - 2, 1));
  const last = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth() + 1, 1));
  const fromYear = from.getUTCFullYear();
  const toYear = to.getUTCFullYear();

  const chains = new Map<string, ComplianceRule[]>();
  for (const r of rulesFor(client, rules)) chains.set(`${r.kind}|${codeOf(r)}`, [...(chains.get(`${r.kind}|${codeOf(r)}`) ?? []), r]);

  const best = new Map<string, { task: GeneratedTask; eff: number }>();
  for (const versions of chains.values()) {
    versions.sort((a, b) => (a.effectiveFrom?.getTime() ?? EPOCH) - (b.effectiveFrom?.getTime() ?? EPOCH));
    versions.forEach((rule, i) => {
      const eff = rule.effectiveFrom?.getTime() ?? EPOCH;
      const until = versions[i + 1] ? (versions[i + 1]!.effectiveFrom?.getTime() ?? EPOCH) : Infinity;
      const plainCode = codeOf(rule) === rule.kind;
      for (const d of dueDates(rule.frequency, first, last, fromYear, toYear)) {
        const ms = d.dueDate.getTime();
        if (!inRange(d.dueDate) || ms < eff || ms >= until) continue;
        const sourceKey = plainCode ? `${client.id}:${rule.kind}:${d.period}` : `${client.id}:${rule.kind}:${codeOf(rule)}:${d.period}`;
        const prev = best.get(sourceKey);
        if (prev && prev.eff >= eff) continue; // two versions claim one filing: the later version wins
        best.set(sourceKey, { eff, task: { kind: rule.kind, title: `${rule.title}: ${d.label}`, sourceKey, period: d.period, dueDate: d.dueDate, verified: rule.verified, ruleId: rule.id } });
      }
    });
  }
  return [...best.values()].map((b) => b.task).sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime() || a.kind.localeCompare(b.kind) || a.sourceKey.localeCompare(b.sourceKey));
}

/** Default horizon when a client is created or the monthly job runs: today through 3 months ahead. */
export function defaultWindow(now: Date): { from: Date; to: Date } {
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 3, now.getUTCDate()));
  return { from, to };
}

// ---- keeping existing tasks in step with the rules -----------------------------------------------------------------

export interface ExistingTask { id: string; sourceKey: string | null; dueDate: Date; title: string; status: string }

export interface RefreshPlan { create: GeneratedTask[]; update: Array<{ id: string; sourceKey: string; dueDate: Date; title: string; was: Date }> }

/**
 * What to do so the calendar matches the rules: make the filings that are missing, and move the ones that are still to
 * come (not done, not yet due) when a rule changed their date or name. Filings already due or finished are history and
 * are never touched.
 */
export function planRefresh(generated: readonly GeneratedTask[], existing: readonly ExistingTask[], today: Date): RefreshPlan {
  const byKey = new Map(existing.filter((e) => e.sourceKey).map((e) => [e.sourceKey!, e]));
  const plan: RefreshPlan = { create: [], update: [] };
  for (const g of generated) {
    const e = byKey.get(g.sourceKey);
    if (!e) { plan.create.push(g); continue; }
    if (e.status === "DONE" || e.dueDate.getTime() < today.getTime()) continue;
    if (e.dueDate.getTime() !== g.dueDate.getTime() || e.title !== g.title) plan.update.push({ id: e.id, sourceKey: g.sourceKey, dueDate: g.dueDate, title: g.title, was: e.dueDate });
  }
  return plan;
}
