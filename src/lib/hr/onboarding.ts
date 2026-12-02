// Onboarding rules, all pure: the default checklist and how a client's own list is written, which documents to ask for,
// what is still missing, when to remind, and how far along a joiner is.
import { addDaysUtc, daysBetween } from "./dates";

export type ChecklistCat = "DOCUMENT" | "FORM" | "IT" | "ASSET" | "INDUCTION" | "HANDOVER" | "OTHER";
export const CHECKLIST_CATS: readonly ChecklistCat[] = ["DOCUMENT", "FORM", "IT", "ASSET", "INDUCTION", "HANDOVER", "OTHER"];
export const CAT_LABEL: Record<ChecklistCat, string> = { DOCUMENT: "Documents", FORM: "Forms", IT: "IT", ASSET: "Assets", INDUCTION: "Induction", HANDOVER: "Handover", OTHER: "Other" };

export interface TemplateItem { category: ChecklistCat; title: string; owner: string; offsetDays: number }

/** The list used when a client has none of its own. Offsets are days from the joining date (negative = before). */
export const DEFAULT_CHECKLIST: readonly TemplateItem[] = [
  { category: "DOCUMENT", title: "Identity and address proof received", owner: "Employee", offsetDays: -3 },
  { category: "DOCUMENT", title: "Education and previous employment papers received", owner: "Employee", offsetDays: -3 },
  { category: "DOCUMENT", title: "Bank details and cancelled cheque received", owner: "Employee", offsetDays: -2 },
  { category: "FORM", title: "Joining form and declarations signed", owner: "HR consultant", offsetDays: 0 },
  { category: "FORM", title: "PF and ESI nomination forms filled", owner: "HR consultant", offsetDays: 3 },
  { category: "IT", title: "Email account created", owner: "Client IT", offsetDays: -1 },
  { category: "IT", title: "Laptop or workstation ready", owner: "Client IT", offsetDays: -1 },
  { category: "ASSET", title: "ID card and access card issued", owner: "Client admin", offsetDays: 0 },
  { category: "INDUCTION", title: "Welcome and workplace tour", owner: "Reporting manager", offsetDays: 0 },
  { category: "INDUCTION", title: "Policies and handbook shared and acknowledged", owner: "HR consultant", offsetDays: 2 },
  { category: "INDUCTION", title: "Role and probation goals agreed", owner: "Reporting manager", offsetDays: 7 },
];

export const dueFrom = (joining: Date | null, offsetDays: number): Date | null => (joining ? addDaysUtc(joining, offsetDays) : null);

const CAT_ALIAS: Record<string, ChecklistCat> = { document: "DOCUMENT", documents: "DOCUMENT", doc: "DOCUMENT", form: "FORM", forms: "FORM", it: "IT", asset: "ASSET", assets: "ASSET", induction: "INDUCTION", handover: "HANDOVER", other: "OTHER" };

/**
 * Reads a client's checklist from text, one item per line:  category | task | owner | days from joining
 * ("Documents | PAN card received | Employee | -2"). Returns the items and a message for each bad line.
 */
export function parseChecklistText(text: string): { items: TemplateItem[]; errors: string[] } {
  const items: TemplateItem[] = [], errors: string[] = [];
  text.replace(/\r\n?/g, "\n").split("\n").forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith("#")) return;
    const [cat = "", title = "", owner = "", off = ""] = line.split("|").map((p) => p.trim());
    const category = CAT_ALIAS[cat.toLowerCase()];
    if (!category) { errors.push(`Line ${i + 1}: "${cat}" is not a category (use ${Object.values(CAT_LABEL).join(", ")})`); return; }
    if (title.length < 2 || title.length > 120) { errors.push(`Line ${i + 1}: the task needs 2 to 120 characters`); return; }
    if (owner.length > 60) { errors.push(`Line ${i + 1}: the owner name is too long`); return; }
    const offsetDays = off === "" ? 0 : Number(off);
    if (!Number.isInteger(offsetDays) || offsetDays < -60 || offsetDays > 180) { errors.push(`Line ${i + 1}: days from joining must be a whole number between -60 and 180`); return; }
    items.push({ category, title, owner: owner || "HR consultant", offsetDays });
  });
  if (items.length > 60) errors.push("A checklist can have 60 items at most");
  return { items, errors };
}

export const formatChecklist = (items: readonly TemplateItem[]): string => items.map((i) => `${CAT_LABEL[i.category]} | ${i.title} | ${i.owner} | ${i.offsetDays}`).join("\n");

export interface ItemState { doneAt: Date | null; dueOn: Date | null }

export interface Progress { total: number; done: number; overdue: number; percent: number }

export function checklistProgress(items: readonly ItemState[], today: Date): Progress {
  const done = items.filter((i) => i.doneAt).length;
  const overdue = items.filter((i) => !i.doneAt && i.dueOn && i.dueOn.getTime() < today.getTime()).length;
  return { total: items.length, done, overdue, percent: items.length ? Math.round((done / items.length) * 100) : 0 };
}

// ── Document requests ────────────────────────────────────────────────────────

export interface RequestItem { key: string; label: string; category: "ID" | "EDUCATION" | "EMPLOYMENT" | "BANK" | "OTHER"; required: boolean }

export const REQUEST_CHOICES: readonly RequestItem[] = [
  { key: "id_proof", label: "ID proof (Aadhaar, passport or voter ID)", category: "ID", required: true },
  { key: "pan", label: "PAN card", category: "ID", required: true },
  { key: "address_proof", label: "Address proof", category: "ID", required: false },
  { key: "photo", label: "Passport-size photo", category: "ID", required: false },
  { key: "education", label: "Highest education certificate", category: "EDUCATION", required: true },
  { key: "prev_relieving", label: "Last employer's relieving or experience letter", category: "EMPLOYMENT", required: false },
  { key: "prev_payslips", label: "Last three payslips", category: "EMPLOYMENT", required: false },
  { key: "bank", label: "Cancelled cheque or first page of bank passbook", category: "BANK", required: true },
];

export const REQUEST_DAY_CHOICES = [7, 14, 30] as const;
export const MAX_UPLOADS_PER_REQUEST = 30;
export const MAX_UPLOADS_PER_ITEM = 3;

export function readRequestItems(json: unknown): RequestItem[] {
  if (!Array.isArray(json)) return [];
  return json.filter((x): x is RequestItem => !!x && typeof x === "object" && typeof (x as RequestItem).key === "string" && typeof (x as RequestItem).label === "string").map((x) => ({ key: x.key, label: x.label, category: x.category ?? "OTHER", required: !!x.required }));
}

export interface RequestStatus { received: RequestItem[]; missing: RequestItem[]; missingRequired: RequestItem[]; complete: boolean }

/** `receivedKeys` are the item keys that have at least one upload. Complete = every required item is in. */
export function requestStatus(items: readonly RequestItem[], receivedKeys: Iterable<string>): RequestStatus {
  const got = new Set(receivedKeys);
  const received = items.filter((i) => got.has(i.key)), missing = items.filter((i) => !got.has(i.key));
  const missingRequired = missing.filter((i) => i.required);
  return { received, missing, missingRequired, complete: missingRequired.length === 0 && items.length > 0 };
}

export const REMINDER_EVERY_DAYS = 2;
export const MAX_REMINDERS = 5;

export interface ReminderState { createdAt: Date; expiresAt: Date; lastReminderAt: Date | null; remindersSent: number; completedAt: Date | null; revokedAt: Date | null }

/** Remind every two days after the link was sent (or the last reminder), up to five times, until it is complete, withdrawn or expired. */
export function reminderDue(r: ReminderState, now: Date): boolean {
  if (r.completedAt || r.revokedAt || r.expiresAt.getTime() <= now.getTime() || r.remindersSent >= MAX_REMINDERS) return false;
  const since = r.lastReminderAt ?? r.createdAt;
  return now.getTime() - since.getTime() >= REMINDER_EVERY_DAYS * 86_400_000 - 60_000;
}

export type LinkLookup = "ok" | "expired" | "withdrawn" | "done";
export function requestLinkState(r: { expiresAt: Date; revokedAt: Date | null; completedAt: Date | null }, now: Date): LinkLookup {
  if (r.revokedAt) return "withdrawn";
  if (r.expiresAt.getTime() <= now.getTime()) return "expired";
  return r.completedAt ? "done" : "ok";
}

// ── Background checks ────────────────────────────────────────────────────────

export const BGV_KINDS = ["Identity", "Address", "Education", "Previous employment", "Criminal record", "Reference", "Other"] as const;
export const BGV_LABEL = { REQUESTED: "Requested", IN_PROGRESS: "In progress", CLEAR: "Clear", DISCREPANCY: "Discrepancy" } as const;
export type BgvState = keyof typeof BGV_LABEL;

export function bgvSummary(checks: readonly { status: BgvState }[]): { total: number; clear: number; open: number; discrepancy: number; verdict: "none" | "pending" | "clear" | "discrepancy" } {
  const clear = checks.filter((c) => c.status === "CLEAR").length, discrepancy = checks.filter((c) => c.status === "DISCREPANCY").length;
  const open = checks.length - clear - discrepancy;
  return { total: checks.length, clear, open, discrepancy, verdict: checks.length === 0 ? "none" : discrepancy ? "discrepancy" : open ? "pending" : "clear" };
}

// ── Who is late, who starts soon ─────────────────────────────────────────────

export const startsThisWeek = (joinedOn: Date | null, today: Date): boolean => !!joinedOn && daysBetween(today, joinedOn) >= 0 && daysBetween(today, joinedOn) <= 7;

/** Default probation: six months after joining, unless the client's contract says otherwise. */
export const PROBATION_MONTHS = 6;
