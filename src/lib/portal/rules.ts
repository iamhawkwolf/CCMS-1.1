// The client portal's small pure rules (T27): what a client may upload, the approval flow, "what needs your action", and notification preferences.
import { detectFile, MAX_FILE_BYTES, safeFileName, type FileKind } from "@/lib/vault/rules";

// ---- uploads (T27.4) ------------------------------------------------------------------------------------------------------

export const UPLOAD_CATEGORIES = { ATTENDANCE: "Attendance sheet", JOINING: "Joining forms", OTHER: "Something else" } as const;
export type UploadCategory = keyof typeof UPLOAD_CATEGORIES;
export const isUploadCategory = (v: string): v is UploadCategory => Object.prototype.hasOwnProperty.call(UPLOAD_CATEGORIES, v);
export const MAX_TITLE = 120;
export const MAX_NOTE = 500;

export { MAX_FILE_BYTES };

export function checkUpload(i: { title: string; category: string; note: string; name: string; bytes: Uint8Array | null }): { error: string } | { kind: FileKind; fileName: string; title: string } {
  const title = i.title.trim();
  if (!isUploadCategory(i.category)) return { error: "Say what the file is" };
  if (title.length < 2) return { error: "Give the file a short title" };
  if (title.length > MAX_TITLE) return { error: `Keep the title under ${MAX_TITLE} characters` };
  if (i.note.length > MAX_NOTE) return { error: `Keep the note under ${MAX_NOTE} characters` };
  if (!i.bytes || i.bytes.length === 0) return { error: "Choose a file" };
  if (i.bytes.length > MAX_FILE_BYTES) return { error: "The file is over 4 MB. Send a smaller one, or split it" };
  const kind = detectFile(i.name, i.bytes);
  if (!kind) return { error: "That file type is not accepted. Send a PDF, JPG, PNG, Word, Excel or CSV file" };
  return { kind, fileName: safeFileName(i.name, kind.ext), title };
}

export const uploadKey = (consultancyId: string, clientId: string, id: string, ext: string): string => `client-uploads/${consultancyId}/${clientId}/${id}.${ext}`;

// ---- approvals (T27.5) ------------------------------------------------------------------------------------------------------

export const APPROVAL_KINDS = { OFFER: "Offer", ATTENDANCE: "Attendance", INVOICE: "Invoice", OTHER: "Something else" } as const;
export type ApprovalKind = keyof typeof APPROVAL_KINDS;
export const isApprovalKind = (v: string): v is ApprovalKind => Object.prototype.hasOwnProperty.call(APPROVAL_KINDS, v);

export const APPROVAL_STATUS_LABEL = { PENDING: "Waiting for you", APPROVED: "Approved", CHANGES_REQUESTED: "Changes requested", CANCELLED: "Withdrawn" } as const;
export type ApprovalStatus = keyof typeof APPROVAL_STATUS_LABEL;
export const STAFF_STATUS_LABEL = { ...APPROVAL_STATUS_LABEL, PENDING: "Waiting for the client" } as const;
export const isDecision = (v: string): v is "APPROVED" | "CHANGES_REQUESTED" => v === "APPROVED" || v === "CHANGES_REQUESTED";

export function checkApprovalRequest(i: { kind: string; title: string; details: string; dueOn: Date | null | "invalid"; today: Date }): string | null {
  if (!isApprovalKind(i.kind)) return "Say what the client is approving";
  if (i.title.trim().length < 3) return "Give it a title the client will recognise";
  if (i.title.trim().length > MAX_TITLE) return `Keep the title under ${MAX_TITLE} characters`;
  if (i.details.length > 1500) return "Keep the details under 1500 characters";
  if (i.dueOn === "invalid") return "The date is not a real date";
  if (i.dueOn && i.dueOn.getTime() < i.today.getTime()) return "The reply-by date has already passed";
  return null;
}

export function checkDecision(decision: string, comment: string): string | null {
  if (!isDecision(decision)) return "Choose approve or ask for changes";
  if (comment.length > 1000) return "Keep the comment under 1000 characters";
  if (decision === "CHANGES_REQUESTED" && comment.trim().length < 3) return "Say what should change";
  return null;
}

/** Where the staff go to see the thing an approval is about. */
export function approvalHref(linkedType: string | null, linkedId: string | null): string | null {
  if (!linkedType || !linkedId) return null;
  if (linkedType === "INVOICE") return `/app/invoices/${linkedId}`;
  if (linkedType === "REQUISITION") return `/app/requisitions/${linkedId}`;
  if (linkedType === "EMPLOYEE") return `/app/employees/${linkedId}`;
  return null;
}

// ---- invoices on the portal (T27.6) ------------------------------------------------------------------------------------------

export type DueState = "paid" | "overdue" | "due_soon" | "upcoming";
export const DUE_SOON_DAYS = 7;

export function dueState(i: { balancePaise: number; dueDate: Date }, today: Date): DueState {
  if (i.balancePaise <= 0) return "paid";
  const days = Math.round((i.dueDate.getTime() - today.getTime()) / 86_400_000);
  return days < 0 ? "overdue" : days <= DUE_SOON_DAYS ? "due_soon" : "upcoming";
}

// ---- what needs the client's action (T27.1) ----------------------------------------------------------------------------------------

export interface ActionItem { text: string; href: string; tone: "red" | "blue" }

export function actionItems(i: { toReview: number; approvals: number; overdueInvoices: number; dueSoonInvoices: number; invoicesOn: boolean; approvalsOn: boolean; reviewOn: boolean; reviewHref?: string }): ActionItem[] {
  const out: ActionItem[] = [];
  const s = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  if (i.approvalsOn && i.approvals > 0) out.push({ text: `${s(i.approvals, "request needs", "requests need")} your approval`, href: "/portal/approvals", tone: "blue" });
  if (i.reviewOn && i.toReview > 0) out.push({ text: `${s(i.toReview, "candidate profile is", "candidate profiles are")} waiting for your review`, href: i.reviewHref ?? "/portal", tone: "blue" });
  if (i.invoicesOn && i.overdueInvoices > 0) out.push({ text: `${s(i.overdueInvoices, "invoice is", "invoices are")} overdue`, href: "/portal/invoices", tone: "red" });
  if (i.invoicesOn && i.dueSoonInvoices > 0) out.push({ text: `${s(i.dueSoonInvoices, "invoice is", "invoices are")} due within a week`, href: "/portal/invoices", tone: "blue" });
  return out;
}

export * from "./prefs";
