// Starter compliance rules. THESE DATES MUST BE CONFIRMED WITH YOUR CA BEFORE LAUNCH:
// due dates differ by state and change by notification. `verified: false` marks rules nobody has signed off.
// Keep this file as data so a CA can review it. Once the platform owner imports these into the rule library (T20.2) the
// library in the database is the one in use, and each change there is a new version with an effective-from date.

export type ComplianceKind = "PF" | "ESI" | "PT" | "TDS" | "LWF" | "BONUS" | "MINWAGE" | "LICENCE";

/** Real filings: finishing one needs the acknowledgement. BONUS, MINWAGE and LICENCE are reminders only. */
export const FILING_KINDS: readonly ComplianceKind[] = ["PF", "ESI", "PT", "TDS", "LWF"];
export const isFilingKind = (k: string | null | undefined): boolean => FILING_KINDS.includes(k as ComplianceKind);

export const KIND_LABEL: Record<ComplianceKind, string> = {
  PF: "Provident Fund", ESI: "ESI", PT: "Professional Tax", TDS: "TDS on salary", LWF: "Labour Welfare Fund",
  BONUS: "Statutory bonus", MINWAGE: "Minimum wages", LICENCE: "Licence renewal",
};
export const KINDS = Object.keys(KIND_LABEL) as ComplianceKind[];
export const isKind = (v: string): v is ComplianceKind => Object.prototype.hasOwnProperty.call(KIND_LABEL, v);

export type Frequency =
  | { type: "MONTHLY"; dayOfNextMonth: number } // filing for month M is due on this day of month M+1
  | { type: "MONTHLY_END" } // due on last day of the same month
  | { type: "YEARLY"; month: number; day: number } // month 1-12; the due date in that calendar year
  | { type: "HALF_YEARLY"; due: Array<{ month: number; day: number }> }
  | { type: "QUARTERLY"; due: Array<{ month: number; day: number }> }; // up to four dates in a calendar year, labelled Q1 to Q4 in order

export interface Rate { label: string; value: string }

export interface ComplianceRule {
  /** Set for rules that come from the library in the database. */
  id?: string;
  kind: ComplianceKind;
  /** Names the rule inside its kind when a kind has several (TDS deposit and TDS return). Defaults to the kind. */
  code?: string;
  /** "*" applies in every state. */
  state: string;
  title: string;
  frequency: Frequency;
  /** The rule applies to filings that fall due on or after this day. Missing = always. */
  effectiveFrom?: Date;
  rates?: Rate[];
  verified: boolean;
  verifiedOn?: Date | null;
  source?: string | null;
  note?: string;
}

export const codeOf = (r: Pick<ComplianceRule, "kind" | "code">): string => r.code || r.kind;

const PF_RATES: Rate[] = [
  { label: "Employee share", value: "12% of PF wages" },
  { label: "Employer share", value: "12% of PF wages (3.67% to the provident fund, 8.33% to the pension scheme)" },
  { label: "Wage ceiling", value: "Rs 15,000 a month for the mandatory scheme" },
  { label: "Admin and insurance charges", value: "Paid by the employer on top; check the current percentages" },
];
const ESI_RATES: Rate[] = [
  { label: "Employee share", value: "0.75% of wages" },
  { label: "Employer share", value: "3.25% of wages" },
  { label: "Wage ceiling", value: "Employees earning up to Rs 21,000 a month" },
];
const SLAB = "Slab based on monthly gross pay. See the state notification for the current slabs.";
const SOURCE = "Starter date. Confirm with your CA.";

export const COMPLIANCE_RULES: readonly ComplianceRule[] = [
  { kind: "PF", state: "*", title: "PF contribution and ECR", frequency: { type: "MONTHLY", dayOfNextMonth: 15 }, rates: PF_RATES, verified: false, note: "EPFO: pay and file ECR by the 15th of the next month." },
  { kind: "ESI", state: "*", title: "ESI contribution", frequency: { type: "MONTHLY", dayOfNextMonth: 15 }, rates: ESI_RATES, verified: false, note: "ESIC: pay by the 15th of the next month." },
  { kind: "TDS", state: "*", title: "TDS deposit (salary)", frequency: { type: "MONTHLY", dayOfNextMonth: 7 }, rates: [{ label: "Rate", value: "Slab rates on each employee's declared tax regime" }], verified: false, note: "Deposit by the 7th of the next month (the March deposit is due by 30 April)." },
  { kind: "TDS", code: "TDS_RETURN", state: "*", title: "TDS return (24Q)", frequency: { type: "QUARTERLY", due: [{ month: 7, day: 31 }, { month: 10, day: 31 }, { month: 1, day: 31 }, { month: 5, day: 31 }] }, verified: false, note: "Quarterly salary TDS return: 31 Jul, 31 Oct, 31 Jan and 31 May." },
  { kind: "PT", state: "KA", title: "Professional Tax (Karnataka)", frequency: { type: "MONTHLY", dayOfNextMonth: 20 }, rates: [{ label: "Rate", value: SLAB }], verified: false },
  { kind: "PT", state: "MH", title: "Professional Tax (Maharashtra)", frequency: { type: "MONTHLY_END" }, rates: [{ label: "Rate", value: SLAB }], verified: false },
  { kind: "PT", state: "TN", title: "Professional Tax (Tamil Nadu)", frequency: { type: "HALF_YEARLY", due: [{ month: 9, day: 30 }, { month: 3, day: 31 }] }, rates: [{ label: "Rate", value: SLAB }], verified: false, note: SOURCE },
  { kind: "PT", state: "AP", title: "Professional Tax (Andhra Pradesh)", frequency: { type: "MONTHLY", dayOfNextMonth: 10 }, rates: [{ label: "Rate", value: SLAB }], verified: false, note: SOURCE },
  { kind: "PT", state: "TS", title: "Professional Tax (Telangana)", frequency: { type: "MONTHLY", dayOfNextMonth: 10 }, rates: [{ label: "Rate", value: SLAB }], verified: false, note: SOURCE },
  { kind: "PT", state: "WB", title: "Professional Tax (West Bengal)", frequency: { type: "MONTHLY", dayOfNextMonth: 21 }, rates: [{ label: "Rate", value: SLAB }], verified: false, note: SOURCE },
  { kind: "PT", state: "GJ", title: "Professional Tax (Gujarat)", frequency: { type: "MONTHLY", dayOfNextMonth: 15 }, rates: [{ label: "Rate", value: SLAB }], verified: false, note: SOURCE },
  { kind: "LWF", state: "KA", title: "Labour Welfare Fund (Karnataka)", frequency: { type: "YEARLY", month: 1, day: 15 }, rates: [{ label: "Amount", value: "Fixed yearly amount per employee and employer. See the state notification." }], verified: false },
  { kind: "LWF", state: "MH", title: "Labour Welfare Fund (Maharashtra)", frequency: { type: "HALF_YEARLY", due: [{ month: 6, day: 30 }, { month: 12, day: 31 }] }, rates: [{ label: "Amount", value: "Fixed amount per employee and employer each half year. See the state notification." }], verified: false, note: SOURCE },
  { kind: "LWF", state: "TN", title: "Labour Welfare Fund (Tamil Nadu)", frequency: { type: "YEARLY", month: 1, day: 31 }, rates: [{ label: "Amount", value: "Fixed yearly amount per employee and employer. See the state notification." }], verified: false, note: SOURCE },
  { kind: "BONUS", state: "*", title: "Statutory bonus payment", frequency: { type: "YEARLY", month: 11, day: 30 }, rates: [{ label: "Rate", value: "8.33% to 20% of wages, on wages up to Rs 7,000 or the minimum wage if higher" }, { label: "Who", value: "Employees earning up to Rs 21,000 a month, in establishments of 20 or more" }], verified: false, note: "Payable within eight months of the end of the financial year. A reminder: check who qualifies and pay it." },
  { kind: "MINWAGE", state: "*", title: "Minimum wage revision check", frequency: { type: "HALF_YEARLY", due: [{ month: 4, day: 1 }, { month: 10, day: 1 }] }, rates: [{ label: "Rates", value: "Differ by state, zone and skill. See the state notification." }], verified: false, note: "A reminder: most revisions take effect on 1 April and 1 October. Check payroll against the new rates." },
];

export const STATES: Record<string, string> = {
  AP: "Andhra Pradesh",
  DL: "Delhi",
  GJ: "Gujarat",
  HR: "Haryana",
  KA: "Karnataka",
  KL: "Kerala",
  MH: "Maharashtra",
  RJ: "Rajasthan",
  TN: "Tamil Nadu",
  TS: "Telangana",
  UP: "Uttar Pradesh",
  WB: "West Bengal",
};

/** Every state and union territory, for the coverage list (T20.8): the states we cover and the ones we do not. */
export const ALL_STATES: Record<string, string> = {
  AN: "Andaman and Nicobar Islands", AP: "Andhra Pradesh", AR: "Arunachal Pradesh", AS: "Assam", BR: "Bihar", CH: "Chandigarh", CG: "Chhattisgarh",
  DN: "Dadra and Nagar Haveli and Daman and Diu", DL: "Delhi", GA: "Goa", GJ: "Gujarat", HR: "Haryana", HP: "Himachal Pradesh", JK: "Jammu and Kashmir",
  JH: "Jharkhand", KA: "Karnataka", KL: "Kerala", LA: "Ladakh", LD: "Lakshadweep", MP: "Madhya Pradesh", MH: "Maharashtra", MN: "Manipur", ML: "Meghalaya",
  MZ: "Mizoram", NL: "Nagaland", OD: "Odisha", PY: "Puducherry", PB: "Punjab", RJ: "Rajasthan", SK: "Sikkim", TN: "Tamil Nadu", TS: "Telangana",
  TR: "Tripura", UP: "Uttar Pradesh", UK: "Uttarakhand", WB: "West Bengal",
};

/** States that, as far as we know, charge no state Professional Tax. Shown as "Not charged", not as a gap. Confirm with your CA. */
export const PT_NOT_LEVIED: readonly string[] = ["DL", "HR", "RJ", "UP", "UK", "HP"];
