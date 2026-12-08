// Privacy and DPDP rules (T28), pure: the consent wording, retention periods, how a person is masked in the log, and the AI rule.

// ---- consent (T28.1, T28.2) -----------------------------------------------------------------------------------------------------

export const CONSENT_TEXT_VERSION = "2026-12";

export const CONSENT_PURPOSES = {
  hiring: "Share my details with the hiring company for this role",
  employment_records: "Keep my employment documents and records for HR and statutory purposes",
  portal_use: "Process my details to provide the client portal",
} as const;
export type ConsentPurpose = keyof typeof CONSENT_PURPOSES;
export const isPurpose = (v: string): v is ConsentPurpose => v in CONSENT_PURPOSES;

export const SUBJECT_KINDS = ["CANDIDATE", "EMPLOYEE", "CLIENT_USER"] as const;
export type SubjectKind = (typeof SUBJECT_KINDS)[number];
export const isSubjectKind = (v: string): v is SubjectKind => (SUBJECT_KINDS as readonly string[]).includes(v);

export const CONSENT_SOURCES = ["upload_link", "portal", "staff_recorded"] as const;

/** The line shown beside an upload. It names who holds the data and why, and points to the policy. */
export function consentLine(consultancyName: string, purpose: ConsentPurpose): string {
  return `By uploading you agree that ${consultancyName} may use these files to ${CONSENT_PURPOSES[purpose].replace(/^(Share|Keep|Process) my/, (_m, v: string) => `${v.toLowerCase()} your`).replace(/ my /g, " your ")}. See the privacy policy for how long we keep them and how to ask for them to be deleted.`;
}

// ---- retention (T28.3) -----------------------------------------------------------------------------------------------------------

export interface RetentionType { key: string; label: string; help: string; defaultMonths: number; minMonths: number; defaultOn: boolean; /** What happens at the end. */ action: "delete" | "anonymise" }

export const RETENTION: readonly RetentionType[] = [
  { key: "notifications", label: "Sent notices", help: "Emails, WhatsApp messages and bell notices already delivered.", defaultMonths: 12, minMonths: 3, defaultOn: true, action: "delete" },
  { key: "resume_uploads", label: "Resumes uploaded but never turned into a profile", help: "The file and what was read from it.", defaultMonths: 3, minMonths: 1, defaultOn: true, action: "delete" },
  { key: "rejected_candidates", label: "Rejected candidate profiles", help: "The profile, its history and the resume file, from the day they were rejected.", defaultMonths: 24, minMonths: 6, defaultOn: false, action: "delete" },
  { key: "exited_employees", label: "Former employees", help: "Personal details, notes and documents are removed; dates and pay history stay so past payroll and filings still reconcile.", defaultMonths: 96, minMonths: 36, defaultOn: false, action: "anonymise" },
];
export const retentionType = (key: string): RetentionType | undefined => RETENTION.find((r) => r.key === key);

export function checkRetention(key: string, months: number): string | null {
  const t = retentionType(key);
  if (!t) return "Unknown kind of record";
  if (!Number.isInteger(months) || months < t.minMonths) return `Keep ${t.label.toLowerCase()} for at least ${t.minMonths} months`;
  if (months > 240) return "Twenty years is the longest period you can set";
  return null;
}

/** Records whose date is before this are past their retention. */
export function retentionCutoff(now: Date, months: number): Date {
  const d = new Date(now);
  d.setUTCMonth(d.getUTCMonth() - months);
  return d;
}

export interface RuleRow { recordType: string; months: number; enabled: boolean }

/** The rule in force for each kind: the saved one, else the built-in default. */
export function effectiveRules(saved: readonly RuleRow[]): Array<RetentionType & { months: number; enabled: boolean; custom: boolean }> {
  return RETENTION.map((t) => {
    const r = saved.find((s) => s.recordType === t.key);
    return { ...t, months: r?.months ?? t.defaultMonths, enabled: r?.enabled ?? t.defaultOn, custom: !!r };
  });
}

// ---- erasing and masking (T28.4) --------------------------------------------------------------------------------------------------

/** Enough to recognise the request in the log, not enough to identify the person: "P*** N***". */
export function maskLabel(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "(unnamed)";
  return parts.slice(0, 3).map((p) => `${[...p][0]}***`).join(" ");
}

export const ERASED_NAME = "Former employee (erased)";

export function checkEraseReason(reason: string): string | null {
  if (reason.trim().length < 5) return "Say briefly why (for example: the person asked in writing on 4 December)";
  if (reason.length > 300) return "Keep the reason under 300 characters";
  return null;
}

/** Digits only, for finding a person's messages by phone number. */
export const phoneDigits = (p: string | null | undefined): string => (p ?? "").replace(/\D/g, "");

/** Last four characters of an ID, for exports and screens. */
export const lastFour = (v: string | null | undefined): string | null => (v && v.length >= 4 ? `XXXX${v.slice(-4)}` : v ? "XXXX" : null);

// ---- the AI rule (T28.8) -----------------------------------------------------------------------------------------------------------

export const STORAGE_MODES = ["SHARED", "OWN"] as const;
export type StorageMode = (typeof STORAGE_MODES)[number];
export const isStorageMode = (v: string): v is StorageMode => (STORAGE_MODES as readonly string[]).includes(v);

export class ExternalAiBlocked extends Error {
  constructor(public readonly clientName: string) { super(`${clientName} keeps its data on its own storage, so it is never sent to an outside AI service.`); }
}

/** Whether anything about this client may be sent to a third-party AI service. Every AI feature must ask this first. */
export const externalAiAllowed = (client: { storageMode: string }): boolean => client.storageMode === "SHARED"; // anything else, including a value we do not know, counts as blocked

export function assertExternalAiAllowed(client: { name: string; storageMode: string }): void {
  if (!externalAiAllowed(client)) throw new ExternalAiBlocked(client.name);
}

// ---- the access log (T28.6) --------------------------------------------------------------------------------------------------------

/** Audit actions that mean someone looked at, took or revealed sensitive data. */
export const ACCESS_ACTIONS: Record<string, string> = {
  "employee.reveal": "Revealed an ID number or bank account",
  "employee.view_sensitive": "Opened salary or personal details",
  "resume.download": "Downloaded a resume",
  "vault.download": "Downloaded a vault document",
  "document.download": "Downloaded a generated document",
  "portal.upload.download": "Downloaded a file a client sent",
  "task.download": "Downloaded a task attachment",
  "export.download": "Exported a report as CSV",
  "privacy.export": "Exported a person's data",
  "privacy.erase": "Erased a person's data",
};
export const ACCESS_KEYS = Object.keys(ACCESS_ACTIONS);
