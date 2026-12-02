// T6.7: turning a sheet of text into candidates. Step one reads the file; step two matches columns to fields (guessed, then
// confirmed by a person); step three checks every row and reports exactly which were skipped and why.
import { parseCtc } from "@/lib/resume/parse";
import { parseCandidateForm, type CandidateDetails } from "./fields";
import { emailKey, phoneKey } from "@/lib/requisition/stages";

export const IMPORT_FIELDS = [
  { key: "name", label: "Name", required: true, hints: ["name", "candidate name", "full name"] },
  { key: "phone", label: "Phone", hints: ["phone", "mobile", "contact", "contact no", "phone number", "mobile number", "mob"] },
  { key: "email", label: "Email", hints: ["email", "e-mail", "mail", "email id", "email address"] },
  { key: "currentCompany", label: "Current company", hints: ["company", "current company", "employer", "organisation", "organization", "current employer"] },
  { key: "location", label: "Location", hints: ["location", "city", "current location", "place", "current city"] },
  { key: "experienceYears", label: "Experience (years)", hints: ["experience", "exp", "total experience", "years of experience", "total exp", "yoe"] },
  { key: "currentCtc", label: "Current CTC", hints: ["current ctc", "ctc", "current salary", "present ctc", "c ctc", "ctc current"] },
  { key: "expectedCtc", label: "Expected CTC", hints: ["expected ctc", "expected salary", "ectc", "e ctc", "ctc expected", "expectation"] },
  { key: "noticeDays", label: "Notice period", hints: ["notice", "notice period", "np", "notice days"] },
  { key: "skills", label: "Skills", hints: ["skills", "key skills", "skill set", "skillset", "technologies"] },
  { key: "tags", label: "Tags", hints: ["tags", "labels"] },
] as const;
export type ImportFieldKey = (typeof IMPORT_FIELDS)[number]["key"];

/** column index per field; absent = not imported. */
export type Mapping = Partial<Record<ImportFieldKey, number>>;

/** Lowercase letters and digits only, so "E-mail", "e mail" and "Email" are the same header. */
const norm = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

/** Best guess of which column holds what. Exact header names win over "contains". Each column is used once. */
export function guessMapping(headers: string[]): Mapping {
  const heads = headers.map(norm);
  const used = new Set<number>();
  const out: Mapping = {};
  const take = (field: (typeof IMPORT_FIELDS)[number], test: (h: string, hint: string) => boolean) => {
    if (out[field.key] !== undefined) return;
    for (const raw of field.hints) {
      const hint = norm(raw);
      const i = heads.findIndex((h, idx) => !used.has(idx) && h !== "" && test(h, hint));
      if (i >= 0) {
        out[field.key] = i;
        used.add(i);
        return;
      }
    }
  };
  for (const f of IMPORT_FIELDS) take(f, (h, hint) => h === hint);
  // Contains-matches only for the longer, unambiguous hints, so "ctc" does not claim "expected ctc".
  for (const f of IMPORT_FIELDS) take(f, (h, hint) => hint.length >= 5 && h.includes(hint));
  return out;
}

/** The mapping the person confirmed, as posted by the form (`map_<field>` = column number or empty). Out-of-range columns are dropped. */
export function mappingFromForm(raw: Record<string, FormDataEntryValue | undefined>, columns: number): Mapping {
  const out: Mapping = {};
  const seen = new Set<number>();
  for (const f of IMPORT_FIELDS) {
    const v = raw[`map_${f.key}`];
    if (typeof v !== "string" || v === "") continue;
    const i = Number(v);
    if (Number.isInteger(i) && i >= 0 && i < columns && !seen.has(i)) {
      out[f.key] = i;
      seen.add(i);
    }
  }
  return out;
}

export function checkMapping(m: Mapping): string | null {
  return m.name === undefined ? "Choose which column holds the candidate's name." : null;
}

// ---- Cell clean-up --------------------------------------------------------------------------------------------

/** Spreadsheets add ".0" to whole numbers; remove it. A number shown as 9.84501E+9 has already lost digits, so it is left alone and the row is rejected, never guessed. */
function tidyNumberText(v: string): string {
  const t = v.trim();
  if (/^\d+\.0+$/.test(t)) return t.replace(/\.0+$/, "");
  return t;
}

export function readExperience(v: string): string {
  const m = /(\d+(?:\.\d+)?)/.exec(v);
  return m ? m[1]! : v.trim();
}

/** "30", "30 days", "2 months", "immediate" -> a number of days as text; anything else is left for the form check to reject. */
export function readNotice(v: string): string {
  const t = v.trim().toLowerCase();
  if (/^(immediate|immediately|nil|none|serving)/.test(t)) return "0";
  const m = /(\d+(?:\.\d+)?)\s*(month|mo|week|wk|day|d)?/.exec(t);
  if (!m) return v.trim();
  const n = Number(m[1]);
  const unit = m[2] ?? "d";
  return String(Math.round(unit.startsWith("m") ? n * 30 : unit.startsWith("w") ? n * 7 : n));
}

/** "12 LPA", "12,00,000", "1200000" -> rupees per year as text. */
export function readMoney(v: string): string {
  const t = tidyNumberText(v);
  if (t === "") return "";
  const parsed = parseCtc(t);
  if (parsed !== null) return String(parsed);
  const plain = t.replace(/[₹,\s]/g, "");
  return /^\d+(\.\d+)?$/.test(plain) ? String(Math.round(Number(plain))) : t;
}

export interface RowOk { row: number; details: CandidateDetails }
export interface RowError { row: number; reason: string; values: string[] }

/** Applies the mapping to one row and runs it through the same checks as the add-candidate form. `row` is the sheet's row number (header = 1). */
export function readRow(cells: string[], mapping: Mapping, row: number): RowOk | RowError {
  const get = (k: ImportFieldKey): string => (mapping[k] === undefined ? "" : (cells[mapping[k]!] ?? "").trim());
  const raw: Record<string, string> = {
    name: get("name"),
    phone: tidyNumberText(get("phone")),
    email: get("email"),
    currentCompany: get("currentCompany"),
    location: get("location"),
    experienceYears: readExperience(get("experienceYears")),
    currentCtc: readMoney(get("currentCtc")),
    expectedCtc: readMoney(get("expectedCtc")),
    noticeDays: readNotice(get("noticeDays")),
    skills: get("skills"),
    tags: get("tags"),
  };
  const parsed = parseCandidateForm(raw);
  return parsed.ok ? { row, details: parsed.value } : { row, reason: parsed.error, values: cells };
}

export interface ExistingKeys { phone: ReadonlyMap<string, string>; email: ReadonlyMap<string, string> }
export interface SkippedDuplicate { row: number; name: string; matches: string; existingId: string | null; values: string[] }

export interface ImportPlan {
  toCreate: RowOk[];
  errors: RowError[];
  duplicates: SkippedDuplicate[];
}

/**
 * Decides what each row does: create it, skip it as already in the pool (or repeated earlier in the file), or reject it with a reason.
 * Rows that are completely empty are ignored. Nothing is merged silently: existing candidates are never changed by an import.
 */
export function planImport(rows: string[][], mapping: Mapping, existing: ExistingKeys): ImportPlan {
  const plan: ImportPlan = { toCreate: [], errors: [], duplicates: [] };
  const phones = new Map(existing.phone);
  const emails = new Map(existing.email);
  rows.forEach((cells, i) => {
    const rowNo = i + 2; // the sheet's own numbering: row 1 is the header
    if (cells.every((c) => c.trim() === "")) return;
    const r = readRow(cells, mapping, rowNo);
    if ("reason" in r) {
      plan.errors.push(r);
      return;
    }
    const pk = phoneKey(r.details.phone);
    const ek = emailKey(r.details.email);
    const hitPhone = pk ? phones.get(pk) : undefined;
    const hitEmail = ek ? emails.get(ek) : undefined;
    if (hitPhone !== undefined || hitEmail !== undefined) {
      plan.duplicates.push({ row: rowNo, name: r.details.name, matches: hitPhone !== undefined ? "phone number" : "email address", existingId: (hitPhone || hitEmail) || null, values: cells });
      return;
    }
    // Later rows in the same file are checked against this one. An empty id marks "from this file".
    if (pk) phones.set(pk, "");
    if (ek) emails.set(ek, "");
    plan.toCreate.push(r);
  });
  return plan;
}

/** The downloadable report: every row that was not imported, in sheet order, with the reason next to its original cells. */
export function reportRows(headers: string[], plan: ImportPlan): string[][] {
  const lines = [
    ...plan.errors.map((e) => ({ row: e.row, result: `Not imported: ${e.reason}`, cells: e.values })),
    ...plan.duplicates.map((d) => ({ row: d.row, result: `Skipped: already in the pool or earlier in this file (same ${d.matches})`, cells: d.values })),
  ].sort((a, b) => a.row - b.row);
  return [["Row", "Result", ...headers], ...lines.map((l) => [String(l.row), l.result, ...l.cells])];
}
