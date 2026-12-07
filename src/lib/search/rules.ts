// Search, export, saved filters and the activity timeline (T26), pure. The database side is in service.ts.

// ---- search ------------------------------------------------------------------------------------------------------

export const MIN_QUERY = 2;
export const MAX_QUERY = 80;

export interface Query {
  /** What was typed, spaces tidied. */
  text: string;
  /** The digits in it, for matching phone numbers whatever way they were written. */
  digits: string;
  /** Mostly digits: treat it as a phone number as well as text. */
  phoneLike: boolean;
  /** The part of a number used to match: the last ten digits (country codes and leading zeros vary). */
  tail: string;
  ok: boolean;
}

export function parseQuery(raw: string | null | undefined): Query {
  const text = (raw ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_QUERY);
  const digits = text.replace(/\D/g, "");
  const letters = text.replace(/[\d\s+()-]/g, "");
  const phoneLike = digits.length >= 4 && letters.length === 0;
  return { text, digits, phoneLike, tail: digits.slice(-10), ok: text.length >= MIN_QUERY };
}

/** "1 hit" / "3 hits". */
export const hitsText = (n: number): string => `${n} ${n === 1 ? "hit" : "hits"}`;

// ---- export ----------------------------------------------------------------------------------------------------

export const EXPORT_KINDS = ["invoices", "tasks", "clients", "employees", "time", "candidates", "requisitions"] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];
export const isExportKind = (v: string): v is ExportKind => (EXPORT_KINDS as readonly string[]).includes(v);

export const EXPORT_LABEL: Record<ExportKind, string> = {
  invoices: "Invoices", tasks: "Tasks", clients: "Clients", employees: "Employees", time: "Tracked time", candidates: "Candidates", requisitions: "Requisitions",
};
export const EXPORT_HINT: Record<ExportKind, string> = {
  invoices: "Number, client, dates, GST split, total, credit notes, TDS, paid and balance. Filter by issue date.",
  tasks: "Title, client, status, due date, owner, filing details, hours tracked. Filter by due date.",
  clients: "Name, GSTIN, state, statutory numbers and the main contact.",
  employees: "Code, name, client, role, status, dates and contact. Pay and ID numbers are never in the file.",
  time: "Every tracked entry: day, person, client, task, hours and whether it is billable. Filter by day.",
  candidates: "Name, phone, email, requisition, client and stage.",
  requisitions: "Title, client, openings, status, deadline and how many profiles.",
};

/** The file name: invoices-2026-12-07.csv */
export const exportFileName = (kind: ExportKind, day: string): string => `${kind}-${day}.csv`;

/** A date typed in a filter, as "2026-12-07" or null. */
export const cleanDay = (v: string | null | undefined): string | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((v ?? "").trim());
  if (!m) return null;
  const d = new Date(`${m[0]}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== m[0] ? null : m[0];
};

/** Paise as rupees to two places, as a number a spreadsheet can add up. */
export const rupees = (paise: number): number => Math.round(paise) / 100;

/** The file starts with a byte-order mark so Excel reads rupee signs, accents and Indian names correctly. */
export const withBom = (csv: string): string => `﻿${csv}`;

// ---- saved filters ------------------------------------------------------------------------------------------------------

export const SAVED_SCOPES = ["TASKS", "INVOICES"] as const;
export type SavedScope = (typeof SAVED_SCOPES)[number];
export const isSavedScope = (v: string): v is SavedScope => (SAVED_SCOPES as readonly string[]).includes(v);
export const SCOPE_PATH: Record<SavedScope, string> = { TASKS: "/app/tasks", INVOICES: "/app/invoices" };
export const MAX_SAVED_PER_SCOPE = 20;
export const MAX_FILTER_NAME = 40;

/** The query string a list was opened with, kept only when it is plain and short. Page numbers and the like are dropped. */
export function cleanFilterQuery(raw: string): string {
  const q = raw.replace(/^\?/, "");
  const out = new URLSearchParams();
  for (const [k, v] of new URLSearchParams(q)) if (/^[a-z]{1,20}$/.test(k) && k !== "error" && v.length > 0 && v.length <= 60) out.set(k, v);
  return out.toString().slice(0, 400);
}

export const checkFilterName = (name: string): string | null => (name.trim().length < 2 ? "Give the view a name (at least 2 characters)" : name.trim().length > MAX_FILTER_NAME ? `Keep the name under ${MAX_FILTER_NAME} characters` : null);

export const savedHref = (scope: SavedScope, query: string): string => (query ? `${SCOPE_PATH[scope]}?${query}` : SCOPE_PATH[scope]);

// ---- the activity timeline -----------------------------------------------------------------------------------------------

const LABELS: Record<string, string> = {
  "task.create": "Task created", "task.update": "Task changed", "task.complete": "Marked done", "task.move": "Moved to another column", "task.reassign": "Given to someone else", "task.comment": "Comment added",
  "task.attach": "File attached", "task.detach": "File removed", "task.download": "File downloaded", "task.delete": "Task deleted", "task.bulk_reassign": "Reassigned with others", "task.billable": "Billing default changed",
  "task.template_apply": "Made from a template", "time.start": "Timer started", "time.stop": "Timer stopped", "time.add": "Time typed in", "time.edit": "Time entry changed", "time.delete": "Time entry removed",
  "invoice.create": "Invoice drafted", "invoice.send": "Sent to the client", "invoice.payment": "Payment recorded", "invoice.line": "Line added", "invoice.line.remove": "Line removed", "invoice.time": "Tracked time added",
  "invoice.tds": "TDS recorded", "invoice.credit": "Credit note issued", "invoice.void": "Cancelled", "invoice.paylink": "Online payment link made",
  "client.assign": "Consultants assigned", "feeplan.save": "Fee plan saved", "feeplan.delete": "Fee plan removed", "time.budget": "Monthly hours budget set",
  "leave.holidays": "Holidays changed", "onboarding.start": "Onboarding started", "exit.start": "Exit started", "exit.update": "Exit changed", "exit.letter": "Letter made", "exit.interview": "Exit interview recorded", "exit.fnf_save": "Full and final saved", "exit.withdraw": "Exit withdrawn",
  "vault.upload": "Document added", "vault.update": "Document changed", "vault.replace": "Document replaced", "vault.bin": "Moved to the bin", "vault.restore": "Restored", "vault.download": "Downloaded",
  "export.download": "Exported",
};

const prettify = (action: string): string => { const t = action.replace(/[._]+/g, " ").trim(); return t.charAt(0).toUpperCase() + t.slice(1); };

/** What happened, in plain words, with the one detail that matters when there is one. */
export function describeAction(action: string, meta?: unknown): string {
  const base = LABELS[action] ?? prettify(action);
  const m = (meta && typeof meta === "object" ? meta : {}) as Record<string, unknown>;
  const detail = typeof m.number === "string" ? m.number : typeof m.receipt === "string" ? `receipt ${m.receipt}` : typeof m.reason === "string" && m.reason ? m.reason : typeof m.status === "string" ? m.status.toLowerCase().replace(/_/g, " ") : null;
  return detail ? `${base}: ${detail}` : base;
}
