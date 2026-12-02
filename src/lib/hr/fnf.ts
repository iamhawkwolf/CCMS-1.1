// Full and final settlement worksheet (T17.4), pure. It is a worksheet, not a verdict: every figure is shown with how it
// was worked out, the consultant can change any input, and nothing here is final until the consultant approves it.
// The rules vary by company policy and by law as it changes, so the page that shows this says so.
import { addDaysUtc, daysBetween, yearsMonthsBetween } from "./dates";

export const GRATUITY_CAP = 2_000_000; // rupees, the ceiling under the Payment of Gratuity Act as last revised

export interface FnfInputs {
  exitKind: "RESIGNATION" | "TERMINATION" | "OTHER";
  joinedOn: string | null; // YYYY-MM-DD
  lastWorkingOn: string; // YYYY-MM-DD
  monthlyGross: number;
  monthlyBasic: number; // basic plus dearness allowance, the base for gratuity and leave encashment
  monthDays: number; // days used to turn a month's gross into a day's pay (30 unless the policy says otherwise)
  encashBasisDays: number; // days used to turn a month's basic into a day's pay for encashment and gratuity (26 by the Act)
  unpaidSalaryDays: number;
  encashDays: number;
  noticeRequiredDays: number;
  noticeServedDays: number;
  noticeWaivedDays: number; // days the company let the person off
  noticePayInLieuDays: number; // days of pay the company gives instead of notice (a termination without notice)
  bonus: number;
  otherEarnings: number;
  reimbursements: number;
  advanceRecovery: number;
  assetRecovery: number;
  otherDeductions: number;
  tds: number;
  gratuityApplies: boolean;
  deathOrDisability: boolean;
  count240: boolean; // treat 4 years and 240 days as the five years
}

export type LineKind = "EARNING" | "DEDUCTION";
export interface FnfLine { key: string; label: string; kind: LineKind; amount: number; how: string }
export interface GratuityResult { eligible: boolean; amount: number; yearsCounted: number; service: { years: number; months: number; days: number }; capped: boolean; reason: string }
export interface FnfResult { lines: FnfLine[]; earnings: number; deductions: number; net: number; shortfallDays: number; gratuity: GratuityResult }

const rupees = (n: number): number => Math.round(Number.isFinite(n) ? n : 0);
export const inr = (n: number): string => `₹${Math.abs(Math.round(n)).toLocaleString("en-IN")}`;

const parseIso = (s: string | null): Date | null => {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? null : d;
};

/**
 * Gratuity under the usual reading of the Payment of Gratuity Act: payable after five years of service (or on death or
 * disablement), at 15 days' basic for each year, a month taken as 26 days, a part year over six months counted as a full year,
 * up to the cap. Whether the Act covers the establishment at all is a choice the consultant makes.
 */
export function gratuity(p: { joinedOn: Date | null; lastWorkingOn: Date; monthlyBasic: number; applies: boolean; deathOrDisability: boolean; count240: boolean; basisDays?: number }): GratuityResult {
  const none = (reason: string, service = { years: 0, months: 0, days: 0 }): GratuityResult => ({ eligible: false, amount: 0, yearsCounted: 0, service, capped: false, reason });
  if (!p.applies) return none("Marked as not covered by the Payment of Gratuity Act");
  if (!p.joinedOn) return none("No joining date on record");
  if (p.lastWorkingOn.getTime() < p.joinedOn.getTime()) return none("The last working day is before the joining date");
  const end = addDaysUtc(p.lastWorkingOn, 1); // the last working day itself counts as service
  const service = yearsMonthsBetween(p.joinedOn, end);
  const totalDays = daysBetween(p.joinedOn, end);
  const fiveYears = service.years >= 5;
  const nearlyFive = p.count240 && totalDays >= 4 * 365 + 240;
  if (!p.deathOrDisability && !fiveYears && !nearlyFive) return none(`Service is ${service.years} years ${service.months} months: gratuity needs five years of continuous service${p.count240 ? " (or 4 years 240 days)" : ""}`, service);
  const yearsCounted = service.years + (service.months > 6 || (service.months === 6 && service.days > 0) ? 1 : 0);
  const raw = (Math.max(0, p.monthlyBasic) * 15 * yearsCounted) / (p.basisDays && p.basisDays > 0 ? p.basisDays : 26);
  const capped = raw > GRATUITY_CAP;
  const amount = rupees(Math.min(raw, GRATUITY_CAP));
  return { eligible: true, amount, yearsCounted, service, capped, reason: p.deathOrDisability && !fiveYears ? "Exit due to death or disablement: the five-year condition does not apply" : `${service.years} years ${service.months} months of service, counted as ${yearsCounted}` };
}

/** Days of notice not served, by how the exit happened. Only a resignation leaves a shortfall for the employee to pay. */
export const noticeShortfall = (required: number, served: number, waived: number): number => Math.max(0, Math.round(required) - Math.round(served) - Math.round(waived));

export function computeFnf(i: FnfInputs): FnfResult {
  const monthDays = i.monthDays > 0 ? i.monthDays : 30, encashDays = i.encashBasisDays > 0 ? i.encashBasisDays : 26;
  const dayPay = i.monthlyGross / monthDays;
  const lines: FnfLine[] = [];
  const add = (key: string, label: string, kind: LineKind, amount: number, how: string, keepZero = false) => { const a = rupees(amount); if (a !== 0 || keepZero) lines.push({ key, label, kind, amount: a, how }); };

  add("salary", "Unpaid salary", "EARNING", dayPay * i.unpaidSalaryDays, `${i.unpaidSalaryDays} days × ${inr(dayPay)} a day (${inr(i.monthlyGross)} ÷ ${monthDays})`);
  add("encash", "Leave encashment", "EARNING", (i.monthlyBasic / encashDays) * i.encashDays, `${i.encashDays} days × ${inr(i.monthlyBasic / encashDays)} a day (basic ${inr(i.monthlyBasic)} ÷ ${encashDays})`);
  const g = gratuity({ joinedOn: parseIso(i.joinedOn), lastWorkingOn: parseIso(i.lastWorkingOn) ?? new Date(0), monthlyBasic: i.monthlyBasic, applies: i.gratuityApplies, deathOrDisability: i.deathOrDisability, count240: i.count240, basisDays: encashDays });
  add("gratuity", "Gratuity", "EARNING", g.amount, g.eligible ? `${inr(i.monthlyBasic)} × 15 × ${g.yearsCounted} years ÷ ${encashDays}${g.capped ? `, limited to the ${inr(GRATUITY_CAP)} cap` : ""}` : `Not payable: ${g.reason}`, !g.eligible && i.gratuityApplies);
  add("noticepay", "Notice pay from the company", "EARNING", dayPay * i.noticePayInLieuDays, `${i.noticePayInLieuDays} days × ${inr(dayPay)}`);
  add("bonus", "Bonus", "EARNING", i.bonus, "As entered");
  add("other", "Other earnings", "EARNING", i.otherEarnings, "As entered");
  add("reimb", "Reimbursements", "EARNING", i.reimbursements, "As entered");

  const shortfall = i.exitKind === "RESIGNATION" ? noticeShortfall(i.noticeRequiredDays, i.noticeServedDays, i.noticeWaivedDays) : 0;
  add("shortfall", "Notice shortfall recovery", "DEDUCTION", dayPay * shortfall, `${shortfall} days short of ${i.noticeRequiredDays} × ${inr(dayPay)}`);
  add("advance", "Advance or loan recovery", "DEDUCTION", i.advanceRecovery, "As entered");
  add("asset", "Company property not returned", "DEDUCTION", i.assetRecovery, "As entered");
  add("deduct", "Other deductions", "DEDUCTION", i.otherDeductions, "As entered");
  add("tds", "Tax deducted at source", "DEDUCTION", i.tds, "As entered: worked out in payroll, not here");

  const earnings = lines.filter((l) => l.kind === "EARNING").reduce((a, l) => a + l.amount, 0);
  const deductions = lines.filter((l) => l.kind === "DEDUCTION").reduce((a, l) => a + l.amount, 0);
  return { lines, earnings, deductions, net: earnings - deductions, shortfallDays: shortfall, gratuity: g };
}

// ── Reading the form ─────────────────────────────────────────────────────────

const NUMBER_FIELDS = ["monthlyGross", "monthlyBasic", "unpaidSalaryDays", "encashDays", "noticeRequiredDays", "noticeServedDays", "noticeWaivedDays", "noticePayInLieuDays", "bonus", "otherEarnings", "reimbursements", "advanceRecovery", "assetRecovery", "otherDeductions", "tds"] as const;
const MAX_MONEY = 100_000_000;

export function parseFnfForm(raw: Record<string, string>, base: Pick<FnfInputs, "exitKind" | "joinedOn" | "lastWorkingOn">): { ok: true; inputs: FnfInputs } | { ok: false; error: string } {
  const out: Record<string, number> = {};
  for (const k of NUMBER_FIELDS) {
    const v = (raw[k] ?? "").replace(/[,\s₹]/g, "");
    const n = v === "" ? 0 : Number(v);
    if (!Number.isFinite(n) || n < 0) return { ok: false, error: `${LABEL[k]}: enter a number, zero or more` };
    if (n > MAX_MONEY) return { ok: false, error: `${LABEL[k]} is too large` };
    out[k] = k.endsWith("Days") ? Math.round(n * 2) / 2 : Math.round(n);
  }
  const monthDays = Number(raw.monthDays || 30), encashBasisDays = Number(raw.encashBasisDays || 26);
  if (![26, 30, 31].includes(monthDays)) return { ok: false, error: "A month's pay is divided by 26, 30 or 31 days" };
  if (![26, 30].includes(encashBasisDays)) return { ok: false, error: "A day's basic is the monthly basic divided by 26 or 30" };
  for (const k of ["unpaidSalaryDays", "encashDays"] as const) if ((out[k] ?? 0) > 400) return { ok: false, error: `${LABEL[k]} looks too high` };
  if ((out.monthlyBasic ?? 0) > (out.monthlyGross ?? 0) && (out.monthlyGross ?? 0) > 0) return { ok: false, error: "The basic pay cannot be more than the gross pay" };
  const on = (k: string) => raw[k] === "on" || raw[k] === "true";
  return { ok: true, inputs: { ...base, monthDays, encashBasisDays, ...(out as Record<(typeof NUMBER_FIELDS)[number], number>), gratuityApplies: on("gratuityApplies"), deathOrDisability: on("deathOrDisability"), count240: on("count240") } };
}

export const LABEL: Record<(typeof NUMBER_FIELDS)[number], string> = {
  monthlyGross: "Monthly gross pay", monthlyBasic: "Monthly basic pay", unpaidSalaryDays: "Unpaid salary days", encashDays: "Leave days to encash", noticeRequiredDays: "Notice required (days)", noticeServedDays: "Notice served (days)",
  noticeWaivedDays: "Notice waived by the company (days)", noticePayInLieuDays: "Notice pay from the company (days)", bonus: "Bonus", otherEarnings: "Other earnings", reimbursements: "Reimbursements", advanceRecovery: "Advance or loan recovery",
  assetRecovery: "Company property not returned", otherDeductions: "Other deductions", tds: "Tax deducted at source",
};

export function readInputs(json: unknown): FnfInputs | null {
  if (!json || typeof json !== "object") return null;
  const j = json as Record<string, unknown>;
  const n = (k: string): number => (typeof j[k] === "number" && Number.isFinite(j[k] as number) ? (j[k] as number) : 0);
  const b = (k: string): boolean => j[k] === true;
  const kind = j.exitKind === "TERMINATION" || j.exitKind === "OTHER" ? j.exitKind : "RESIGNATION";
  return {
    exitKind: kind, joinedOn: typeof j.joinedOn === "string" ? j.joinedOn : null, lastWorkingOn: typeof j.lastWorkingOn === "string" ? j.lastWorkingOn : "",
    monthlyGross: n("monthlyGross"), monthlyBasic: n("monthlyBasic"), monthDays: n("monthDays") || 30, encashBasisDays: n("encashBasisDays") || 26, unpaidSalaryDays: n("unpaidSalaryDays"), encashDays: n("encashDays"),
    noticeRequiredDays: n("noticeRequiredDays"), noticeServedDays: n("noticeServedDays"), noticeWaivedDays: n("noticeWaivedDays"), noticePayInLieuDays: n("noticePayInLieuDays"),
    bonus: n("bonus"), otherEarnings: n("otherEarnings"), reimbursements: n("reimbursements"), advanceRecovery: n("advanceRecovery"), assetRecovery: n("assetRecovery"), otherDeductions: n("otherDeductions"), tds: n("tds"),
    gratuityApplies: b("gratuityApplies"), deathOrDisability: b("deathOrDisability"), count240: b("count240"),
  };
}
