// The fields a template can use. "Auto" fields are filled from the account (consultancy, signer, client, today);
// every other field is typed in when the document is made. A template may use any dotted name: a name that is not in
// this list becomes a plain text box labelled from its last word.
export type FieldType = "text" | "longtext" | "date" | "money" | "number";

export interface FieldDef {
  path: string;
  label: string;
  type: FieldType;
  group: string;
  auto?: boolean;
  /** Shown in previews and by "Insert field". */
  sample: string;
  /** Pre-filled in the form. */
  default?: string;
}

const f = (path: string, label: string, type: FieldType, group: string, sample: string, extra: Partial<FieldDef> = {}): FieldDef => ({ path, label, type, group, sample, ...extra });

export const FIELDS: readonly FieldDef[] = [
  f("today", "Today's date", "date", "Filled in for you", "2026-12-05", { auto: true }),
  f("consultancy.name", "Your consultancy name", "text", "Filled in for you", "Acme HR Advisors", { auto: true }),
  f("consultancy.address", "Your address", "text", "Filled in for you", "12 MG Road, Bengaluru 560001", { auto: true }),
  f("consultancy.email", "Your contact email", "text", "Filled in for you", "hello@acmehr.in", { auto: true }),
  f("consultancy.phone", "Your contact phone", "text", "Filled in for you", "080 4000 1200", { auto: true }),
  f("consultancy.gstin", "Your GSTIN", "text", "Filled in for you", "29ABCDE1234F1Z5", { auto: true }),
  f("consultancy.pan", "Your PAN", "text", "Filled in for you", "ABCDE1234F", { auto: true }),
  f("signer.name", "Signer's name (you)", "text", "Filled in for you", "Santhosh R", { auto: true }),
  f("client.name", "Client company", "text", "Filled in for you", "Acme Textiles Pvt Ltd", { auto: true }),
  f("client.address", "Client address", "text", "Filled in for you", "Plot 7, Peenya Industrial Area, Bengaluru", { auto: true }),
  f("client.state", "Client state", "text", "Filled in for you", "Karnataka", { auto: true }),
  f("client.gstin", "Client GSTIN", "text", "Filled in for you", "29AAACA1111A1Z1", { auto: true }),

  f("signer.title", "Signer's designation", "text", "Letter", "Authorised Signatory", { default: "Authorised Signatory" }),
  f("letter.refNo", "Reference number", "text", "Letter", "AHR/OFF/2026/014"),
  f("letter.date", "Letter date", "date", "Letter", "2026-12-05"),
  f("letter.effectiveDate", "Effective from", "date", "Letter", "2027-01-01"),
  f("letter.reason", "Reason", "longtext", "Letter", "Delay in submitting the monthly attendance report on three occasions in November."),
  f("letter.details", "Details", "longtext", "Letter", "Please be present at the office at 10:00 am on the date of joining."),

  f("candidate.name", "Candidate name", "text", "Candidate", "Priya Nair"),
  f("candidate.address", "Candidate address", "longtext", "Candidate", "21 Lake View Road, HSR Layout, Bengaluru 560102"),
  f("candidate.email", "Candidate email", "text", "Candidate", "priya.nair@example.com"),
  f("candidate.phone", "Candidate phone", "text", "Candidate", "98450 12345"),

  f("offer.designation", "Designation offered", "text", "Offer", "Senior Accountant"),
  f("offer.department", "Department", "text", "Offer", "Finance"),
  f("offer.location", "Work location", "text", "Offer", "Bengaluru"),
  f("offer.ctc", "Annual CTC", "money", "Offer", "1200000"),
  f("offer.joiningDate", "Date of joining", "date", "Offer", "2027-01-04"),
  f("offer.validTill", "Offer valid till", "date", "Offer", "2026-12-12"),
  f("offer.reportingTo", "Reports to", "text", "Offer", "Finance Controller"),
  f("offer.probationMonths", "Probation (months)", "number", "Offer", "6"),
  f("offer.noticeDays", "Notice period (days)", "number", "Offer", "60"),

  f("employee.name", "Employee name", "text", "Employee", "Priya Nair"),
  f("employee.id", "Employee ID", "text", "Employee", "EMP-0142"),
  f("employee.designation", "Designation", "text", "Employee", "Senior Accountant"),
  f("employee.department", "Department", "text", "Employee", "Finance"),
  f("employee.joiningDate", "Date of joining", "date", "Employee", "2024-02-01"),
  f("employee.lastWorkingDate", "Last working day", "date", "Employee", "2026-12-31"),
  f("employee.resignationDate", "Resignation date", "date", "Employee", "2026-11-02"),
  f("employee.oldCtc", "Current annual CTC", "money", "Employee", "1000000"),
  f("employee.newCtc", "Revised annual CTC", "money", "Employee", "1150000"),
];

const BY_PATH = new Map(FIELDS.map((x) => [x.path, x]));

export const PATH = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)*$/;

const words = (s: string): string => s.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase());

/** The definition for a name, inventing one (text, or date/money by the name's ending) for names we do not list. */
export function fieldDef(path: string): FieldDef {
  const known = BY_PATH.get(path);
  if (known) return known;
  const last = path.split(".").pop()!;
  const type: FieldType = /date$/i.test(last) ? "date" : /(ctc|amount|salary|fee|pay)$/i.test(last) ? "money" : "text";
  const sample = type === "date" ? "2026-12-05" : type === "money" ? "500000" : "Sample";
  return { path, label: words(last), type, group: "Other", sample };
}

export const isAuto = (path: string): boolean => BY_PATH.get(path)?.auto === true;

/** Sample values for previews and the starter-template self-check. */
export function sampleData(paths: Iterable<string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of paths) out[p] = fieldDef(p).sample;
  return out;
}

export function groupedFields(): Array<{ group: string; fields: FieldDef[] }> {
  const map = new Map<string, FieldDef[]>();
  for (const x of FIELDS) map.set(x.group, [...(map.get(x.group) ?? []), x]);
  return [...map.entries()].map(([group, fields]) => ({ group, fields }));
}
