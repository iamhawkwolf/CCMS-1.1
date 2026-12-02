// Reading and checking an employee's details, from the form or from an imported file. Pure.
import { parseAmount } from "@/lib/docs/format";
import { toWhatsAppNumber } from "@/lib/whatsapp/phone";
import { mapHeaders, parseCsv } from "./csv";
import { addDaysUtc, parseDateInput } from "./dates";

export const STATUS_LABEL = { ONBOARDING: "Onboarding", ACTIVE: "Active", ON_NOTICE: "On notice", EXITED: "Exited" } as const;
export type EmpStatus = keyof typeof STATUS_LABEL;
export const STATUSES = Object.keys(STATUS_LABEL) as EmpStatus[];
export const GENDERS = ["Female", "Male", "Other"] as const;

export interface EmployeeData {
  name: string;
  empCode: string | null;
  email: string | null;
  phone: string | null;
  designation: string | null;
  department: string | null;
  location: string | null;
  joinedOn: Date | null;
  dateOfBirth: Date | null;
  gender: string | null;
  address: string | null;
  emergencyName: string | null;
  emergencyPhone: string | null;
  noticeDays: number | null;
  probationEndsOn: Date | null;
  annualCtc: number | null;
}

export type EmployeeErrors = Partial<Record<keyof EmployeeData, string>>;
export type Parsed = { ok: true; data: EmployeeData } | { ok: false; errors: EmployeeErrors };

const text = (raw: string | undefined, max: number, label: string, errors: EmployeeErrors, key: keyof EmployeeData): string | null => {
  const v = (raw ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
  if (v.length > max) { errors[key] = `${label} is too long (${max} characters at most)`; return null; }
  return v || null;
};

/** `allowSalary` is false for roles that may not set pay: a salary typed anyway is ignored, never saved. */
export function parseEmployee(raw: Record<string, string | undefined>, opts: { allowSalary: boolean; today?: Date }): Parsed {
  const errors: EmployeeErrors = {};
  const today = opts.today ?? new Date();
  const name = (raw.name ?? "").replace(/\s+/g, " ").trim();
  if (name.length < 2) errors.name = "Enter the employee's name";
  else if (name.length > 120) errors.name = "The name is too long";

  const empCode = text(raw.empCode, 30, "The employee code", errors, "empCode");
  const email = text(raw.email, 200, "The email", errors, "email")?.toLowerCase() ?? null;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = "Enter a valid email";
  const phone = text(raw.phone, 30, "The phone", errors, "phone");
  if (phone && !toWhatsAppNumber(phone)) errors.phone = "Enter a 10-digit Indian mobile number";
  const emergencyPhone = text(raw.emergencyPhone, 30, "The phone", errors, "emergencyPhone");
  if (emergencyPhone && !toWhatsAppNumber(emergencyPhone)) errors.emergencyPhone = "Enter a 10-digit Indian mobile number";

  const date = (key: "joinedOn" | "dateOfBirth" | "probationEndsOn"): Date | null => {
    const d = parseDateInput(raw[key]);
    if (d === "invalid") { errors[key] = "Enter a date like 2026-12-31 or 31/12/2026"; return null; }
    return d;
  };
  const joinedOn = date("joinedOn");
  const dateOfBirth = date("dateOfBirth");
  const probationEndsOn = date("probationEndsOn");
  if (dateOfBirth) {
    const age = (today.getTime() - dateOfBirth.getTime()) / (365.25 * 86_400_000);
    if (age < 14 || age > 90) errors.dateOfBirth = "Check the date of birth";
  }
  if (joinedOn && joinedOn.getTime() > addDaysUtc(today, 366).getTime()) errors.joinedOn = "That joining date is more than a year away";
  if (joinedOn && probationEndsOn && probationEndsOn.getTime() < joinedOn.getTime()) errors.probationEndsOn = "Probation cannot end before joining";

  const gender = (raw.gender ?? "").trim();
  if (gender && !(GENDERS as readonly string[]).includes(gender)) errors.gender = "Choose Female, Male or Other";

  let noticeDays: number | null = null;
  if ((raw.noticeDays ?? "").trim()) {
    const n = Number(raw.noticeDays);
    if (!Number.isInteger(n) || n < 0 || n > 365) errors.noticeDays = "Notice period is a number of days, 0 to 365";
    else noticeDays = n;
  }

  let annualCtc: number | null = null;
  if (opts.allowSalary && (raw.annualCtc ?? "").trim()) {
    const n = parseAmount(raw.annualCtc!);
    if (n === null || n < 0 || n > 10_00_00_000) errors.annualCtc = "Enter the yearly amount in rupees, like 600000";
    else annualCtc = Math.round(n);
  }

  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    data: {
      name, empCode, email, phone, designation: text(raw.designation, 120, "Designation", errors, "designation"), department: text(raw.department, 120, "Department", errors, "department"),
      location: text(raw.location, 120, "Location", errors, "location"), joinedOn, dateOfBirth, gender: gender || null, address: text(raw.address, 500, "The address", errors, "address"),
      emergencyName: text(raw.emergencyName, 120, "The name", errors, "emergencyName"), emergencyPhone, noticeDays, probationEndsOn, annualCtc,
    },
  };
}

// ── Import from a spreadsheet saved as CSV ───────────────────────────────────

export const IMPORT_COLUMNS = ["name", "empCode", "email", "phone", "designation", "department", "location", "joinedOn", "dateOfBirth", "gender", "noticeDays", "annualCtc"] as const;
export const IMPORT_LIMIT = 500;

const ALIASES: Record<string, string[]> = {
  name: ["employee name", "full name"],
  empCode: ["emp code", "employee code", "employee id", "emp id", "code"],
  email: ["email id", "mail"],
  phone: ["mobile", "mobile number", "phone number", "contact"],
  designation: ["title", "job title", "role"],
  department: ["dept"],
  location: ["city", "work location", "branch"],
  joinedOn: ["date of joining", "doj", "joining date", "joined"],
  dateOfBirth: ["dob", "date of birth", "birth date"],
  gender: ["sex"],
  noticeDays: ["notice", "notice period", "notice period days"],
  annualCtc: ["ctc", "annual ctc", "salary", "annual salary"],
};

export interface ImportResult {
  rows: Array<{ line: number; data: EmployeeData }>;
  errors: Array<{ line: number; message: string }>;
  unknownColumns: string[];
  ignoredSalary: boolean;
  fatal?: string;
}

export function readEmployeeCsv(text: string, opts: { allowSalary: boolean; existingCodes: Iterable<string>; today?: Date }): ImportResult {
  const out: ImportResult = { rows: [], errors: [], unknownColumns: [], ignoredSalary: false };
  const table = parseCsv(text);
  if (table.length < 2) return { ...out, fatal: "The file has no rows. The first row must be the column names, then one employee per row." };
  const { index, unknown } = mapHeaders(table[0]!, ALIASES);
  out.unknownColumns = unknown;
  if (!("name" in index)) return { ...out, fatal: "There is no \"name\" column. Use the template: its first row lists the columns." };
  if (table.length - 1 > IMPORT_LIMIT) return { ...out, fatal: `The file has more than ${IMPORT_LIMIT} employees. Split it and import in parts.` };
  out.ignoredSalary = !opts.allowSalary && "annualCtc" in index;

  const seen = new Set([...opts.existingCodes].map((c) => c.toLowerCase()));
  for (let i = 1; i < table.length; i++) {
    const line = i + 1;
    const cells = table[i]!;
    const raw: Record<string, string> = {};
    for (const [field, at] of Object.entries(index)) raw[field] = cells[at] ?? "";
    const parsed = parseEmployee(raw, { allowSalary: opts.allowSalary, today: opts.today });
    if (!parsed.ok) { out.errors.push({ line, message: Object.values(parsed.errors).join("; ") }); continue; }
    const code = parsed.data.empCode?.toLowerCase();
    if (code) {
      if (seen.has(code)) { out.errors.push({ line, message: `Employee code ${parsed.data.empCode} is already used` }); continue; }
      seen.add(code);
    }
    out.rows.push({ line, data: parsed.data });
  }
  return out;
}

export const TEMPLATE_CSV = [IMPORT_COLUMNS.join(","), "Priya Nair,EMP-001,priya@example.com,98450 12345,Senior Accountant,Finance,Bengaluru,2024-02-01,1992-06-15,Female,60,", ""].join("\n");
