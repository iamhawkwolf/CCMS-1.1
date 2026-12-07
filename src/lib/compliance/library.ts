// The rule library (T20.1, T20.2): turning rows of the database into rules, reading what the platform owner types, and
// describing a rule in plain words. Pure: the database side is in rules-service.ts.
import { codeOf, isKind, type ComplianceKind, type ComplianceRule, type Frequency, type Rate } from "./rules";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const daysIn = (m1: number): number => new Date(Date.UTC(2024, m1, 0)).getUTCDate(); // 2024 is a leap year: 29 Feb is allowed

const ordinal = (n: number): string => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th"}`;

const validSlot = (s: unknown): s is { month: number; day: number } => !!s && typeof s === "object" && Number.isInteger((s as { month: unknown }).month) && Number.isInteger((s as { day: unknown }).day)
  && (s as { month: number }).month >= 1 && (s as { month: number }).month <= 12 && (s as { day: number }).day >= 1 && (s as { day: number }).day <= daysIn((s as { month: number }).month);

/** Reads the JSON stored with a rule back into a frequency, or null when it is not one. */
export function parseFrequency(v: unknown): Frequency | null {
  if (!v || typeof v !== "object") return null;
  const f = v as Record<string, unknown>;
  switch (f.type) {
    case "MONTHLY": return Number.isInteger(f.dayOfNextMonth) && (f.dayOfNextMonth as number) >= 1 && (f.dayOfNextMonth as number) <= 31 ? { type: "MONTHLY", dayOfNextMonth: f.dayOfNextMonth as number } : null;
    case "MONTHLY_END": return { type: "MONTHLY_END" };
    case "YEARLY": return validSlot(f) ? { type: "YEARLY", month: f.month as number, day: f.day as number } : null;
    case "HALF_YEARLY": return Array.isArray(f.due) && f.due.length === 2 && f.due.every(validSlot) ? { type: "HALF_YEARLY", due: f.due.map((s) => ({ month: s.month, day: s.day })) } : null;
    case "QUARTERLY": return Array.isArray(f.due) && f.due.length >= 1 && f.due.length <= 4 && f.due.every(validSlot) ? { type: "QUARTERLY", due: f.due.map((s) => ({ month: s.month, day: s.day })) } : null;
    default: return null;
  }
}

const slotText = (s: { month: number; day: number }): string => `${s.day} ${MONTHS[s.month - 1]}`;

export function describeFrequency(f: Frequency): string {
  switch (f.type) {
    case "MONTHLY": return `Every month, by the ${ordinal(f.dayOfNextMonth)} of the next month`;
    case "MONTHLY_END": return "Every month, by the last day of the month";
    case "YEARLY": return `Every year, by ${slotText(f)}`;
    case "HALF_YEARLY": return `Twice a year: ${f.due.map(slotText).join(" and ")}`;
    case "QUARTERLY": return `Each quarter: ${f.due.map(slotText).join(", ")}`;
  }
}

/** "30 Sep, 31 Mar" (or "30/9, 31/3") into dates. Null = something in it is not a real date. */
export function parseSlots(text: string): Array<{ month: number; day: number }> | null {
  const parts = text.split(/[,;\n]+/).map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return null;
  const out: Array<{ month: number; day: number }> = [];
  for (const p of parts) {
    let m: RegExpExecArray | null;
    let day: number, month: number;
    if ((m = /^(\d{1,2})\s*[ -]?\s*([A-Za-z]{3,9})$/.exec(p))) {
      day = +m[1]!; month = MONTHS.findIndex((x) => m![2]!.toLowerCase().startsWith(x.toLowerCase())) + 1;
    } else if ((m = /^(\d{1,2})[/-](\d{1,2})$/.exec(p))) { day = +m[1]!; month = +m[2]!; }
    else return null;
    const slot = { month, day };
    if (!validSlot(slot)) return null;
    out.push(slot);
  }
  return out;
}

export interface FrequencyForm { type: string; day?: string; month?: string; slots?: string }

/** The frequency the platform owner described in the form, or an error to show. */
export function buildFrequency(i: FrequencyForm): { ok: true; frequency: Frequency } | { ok: false; error: string } {
  const bad = (error: string) => ({ ok: false as const, error });
  switch (i.type) {
    case "MONTHLY": {
      const d = Number(i.day);
      return Number.isInteger(d) && d >= 1 && d <= 31 ? { ok: true, frequency: { type: "MONTHLY", dayOfNextMonth: d } } : bad("Enter the day of the next month, from 1 to 31");
    }
    case "MONTHLY_END": return { ok: true, frequency: { type: "MONTHLY_END" } };
    case "YEARLY": {
      const f = parseFrequency({ type: "YEARLY", month: Number(i.month), day: Number(i.day) });
      return f ? { ok: true, frequency: f } : bad("Enter a real month (1 to 12) and day");
    }
    case "HALF_YEARLY": case "QUARTERLY": {
      const slots = parseSlots(i.slots ?? "");
      if (!slots) return bad('Write the due dates like "30 Sep, 31 Mar"');
      if (i.type === "HALF_YEARLY" && slots.length !== 2) return bad("A half-yearly rule has exactly two due dates");
      if (i.type === "QUARTERLY" && (slots.length < 1 || slots.length > 4)) return bad("A quarterly rule has one to four due dates");
      return { ok: true, frequency: { type: i.type, due: slots } as Frequency };
    }
    default: return bad("Pick how often it falls due");
  }
}

/** One rate per line, "Employee share | 12% of PF wages". */
export function parseRates(text: string): Rate[] {
  return text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 12).map((l) => {
    const [label, ...rest] = l.split("|");
    return rest.length ? { label: (label ?? "").trim().slice(0, 60), value: rest.join("|").trim().slice(0, 300) } : { label: "Rate", value: l.slice(0, 300) };
  }).filter((r) => r.value);
}
export const rateLines = (rates: readonly Rate[]): string => rates.map((r) => `${r.label} | ${r.value}`).join("\n");
export function readRates(v: unknown): Rate[] {
  return Array.isArray(v) ? v.filter((r): r is Rate => !!r && typeof (r as Rate).label === "string" && typeof (r as Rate).value === "string").slice(0, 12) : [];
}

export interface RuleRow {
  id: string; kind: string; code: string; state: string; title: string; frequency: unknown; effectiveFrom: Date; rates: unknown;
  source: string | null; note: string | null; verified: boolean; verifiedOn: Date | null;
}

/** A library row as a rule the generator can use. Rows whose stored frequency is not valid are dropped. */
export function toRule(row: RuleRow): ComplianceRule | null {
  const frequency = parseFrequency(row.frequency);
  if (!frequency || !isKind(row.kind)) return null;
  return { id: row.id, kind: row.kind as ComplianceKind, code: row.code, state: row.state, title: row.title, frequency, effectiveFrom: row.effectiveFrom, rates: readRates(row.rates), verified: row.verified, verifiedOn: row.verifiedOn, source: row.source, note: row.note ?? undefined };
}

export const ruleName = (r: Pick<ComplianceRule, "kind" | "code" | "state">): string => `${r.kind}${codeOf(r) !== r.kind ? ` (${codeOf(r)})` : ""} · ${r.state === "*" ? "All states" : r.state}`;

/** The versions of each rule in order, newest last, grouped by kind, code and state. */
export function chains(rules: readonly ComplianceRule[]): Array<{ key: string; kind: ComplianceKind; code: string; state: string; versions: ComplianceRule[] }> {
  const map = new Map<string, { key: string; kind: ComplianceKind; code: string; state: string; versions: ComplianceRule[] }>();
  for (const r of rules) {
    const key = `${r.kind}|${codeOf(r)}|${r.state}`;
    const g = map.get(key) ?? { key, kind: r.kind, code: codeOf(r), state: r.state, versions: [] };
    g.versions.push(r);
    map.set(key, g);
  }
  for (const g of map.values()) g.versions.sort((a, b) => (a.effectiveFrom?.getTime() ?? 0) - (b.effectiveFrom?.getTime() ?? 0));
  return [...map.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.code.localeCompare(b.code) || a.state.localeCompare(b.state));
}

/** What a new or changed version means, in a line, for the change log and the notice. */
export function changeSummary(after: Pick<ComplianceRule, "title" | "frequency" | "effectiveFrom">, before?: Pick<ComplianceRule, "title" | "frequency">): string {
  const from = after.effectiveFrom ? after.effectiveFrom.toISOString().slice(0, 10) : "now";
  return before && JSON.stringify(before.frequency) !== JSON.stringify(after.frequency)
    ? `${after.title}: ${describeFrequency(before.frequency)} becomes ${describeFrequency(after.frequency).toLowerCase()}, from ${from}`
    : `${after.title}: ${describeFrequency(after.frequency)}, from ${from}`;
}

/** The values to put back into the form for a rule's frequency. */
export function frequencyForm(f: Frequency): Required<FrequencyForm> {
  switch (f.type) {
    case "MONTHLY": return { type: "MONTHLY", day: String(f.dayOfNextMonth), month: "", slots: "" };
    case "MONTHLY_END": return { type: "MONTHLY_END", day: "", month: "", slots: "" };
    case "YEARLY": return { type: "YEARLY", day: String(f.day), month: String(f.month), slots: "" };
    default: return { type: f.type, day: "", month: "", slots: f.due.map(slotText).join(", ") };
  }
}
