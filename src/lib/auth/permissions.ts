// What each role may do, in one place. The Team page shows this table and server code enforces it with
// requireCan(). Client users have no staff actions at all: they only use the portal (see src/app/portal).
import type { Role } from "@prisma/client";

export type Action = "team.manage" | "clients.create" | "clients.assign" | "settings.manage" | "templates.manage" | "documents.create" | "requisitions.manage" | "candidates.manage" | "fees.manage"
  // M3: HR records. Pay and full ID numbers stay with admins; consultants do the day-to-day work on assigned clients.
  | "employees.manage" | "employees.salary" | "employees.reveal"
  | "vault.manage" | "vault.purge"
  // M4: moving many tasks between people at once.
  | "tasks.bulk"
  // M5: setting up, preparing and sending the monthly report to a client.
  | "reports.manage"
  // M6: the delivery screen for notifications: failures, retries and unsubscribed addresses.
  | "notifications.manage"
  // M6: privacy requests, consent register, retention and the access log.
  | "privacy.manage";

export const ACTION_ROLES: Record<Action, readonly Role[]> = {
  "team.manage": ["ADMIN"],
  "clients.create": ["ADMIN"],
  "clients.assign": ["ADMIN"],
  "settings.manage": ["ADMIN"],
  "templates.manage": ["ADMIN"],
  "documents.create": ["ADMIN", "CONSULTANT"],
  "requisitions.manage": ["ADMIN", "CONSULTANT"],
  "candidates.manage": ["ADMIN", "CONSULTANT"],
  "fees.manage": ["ADMIN"],
  "employees.manage": ["ADMIN", "CONSULTANT"],
  "employees.salary": ["ADMIN"],
  "employees.reveal": ["ADMIN"],
  "vault.manage": ["ADMIN", "CONSULTANT"],
  "vault.purge": ["ADMIN"],
  "tasks.bulk": ["ADMIN"],
  "reports.manage": ["ADMIN"],
  "notifications.manage": ["ADMIN"],
  "privacy.manage": ["ADMIN"],
};

export const can = (role: Role, action: Action): boolean => ACTION_ROLES[action].includes(role);

export type Access = "yes" | "no" | string;

export interface PermissionRow { what: string; admin: Access; consultant: Access; client: Access }

/** Shown on the Team page. Each row describes how the code behaves today; keep them in step. */
export const PERMISSION_TABLE: readonly PermissionRow[] = [
  { what: "See clients", admin: "All clients", consultant: "Assigned clients", client: "Own company, in the portal" },
  { what: "Add clients and assign consultants", admin: "yes", consultant: "no", client: "no" },
  { what: "Work tasks, requisitions, profiles and invoices", admin: "All clients", consultant: "Assigned clients", client: "no" },
  { what: "Raise requisitions and review profiles", admin: "no", consultant: "no", client: "yes" },
  { what: "Download resumes", admin: "yes", consultant: "Assigned clients", client: "no" },
  { what: "Settings, feature switches and plan", admin: "yes", consultant: "no", client: "no" },
  { what: "Consultancy profile, logo and bank details", admin: "yes", consultant: "no", client: "no" },
  { what: "Own profile, signature and password", admin: "yes", consultant: "yes", client: "no" },
  { what: "Edit letter templates", admin: "yes", consultant: "no", client: "no" },
  { what: "Make letters and share them by link", admin: "All clients", consultant: "Assigned clients", client: "no" },
  { what: "Log, edit, assign, hold, cancel and copy requisitions", admin: "All clients", consultant: "Assigned clients", client: "no" },
  { what: "Candidate pool: search, add, import, merge, notes, consent and do-not-submit", admin: "All candidates", consultant: "All candidates (history only for assigned clients)", client: "no" },
  { what: "Placement fee terms per client, and credit notes", admin: "yes", consultant: "no", client: "no" },
  { what: "Staff profiles: add, edit, import, job history, notes", admin: "All clients", consultant: "Assigned clients", client: "no" },
  { what: "Staff salary, and full PAN, Aadhaar and bank numbers", admin: "yes (each view logged)", consultant: "Masked ID numbers only; no salary", client: "no" },
  { what: "Document vault: upload, replace, share by link, move to bin", admin: "All clients", consultant: "Assigned clients", client: "Only documents marked visible, own company" },
  { what: "Delete vault documents for good", admin: "yes", consultant: "no", client: "no" },
  { what: "Tasks: create, comment, attach, reassign one by one", admin: "All clients", consultant: "Assigned clients", client: "no" },
  { what: "Reassign many tasks at once", admin: "yes", consultant: "no", client: "no" },
  { what: "Invoices: draft, send, record payments and TDS, time tracking", admin: "All clients", consultant: "Assigned clients", client: "no" },
  { what: "Set each client's fees, issue credit notes, cancel invoices", admin: "yes", consultant: "no", client: "no" },
  { what: "Monthly client reports: set up, edit the note, send", admin: "yes", consultant: "See the history for assigned clients", client: "Read their own, in the portal" },
  { what: "Team: invite, deactivate, assign", admin: "yes", consultant: "no", client: "no" },
];
