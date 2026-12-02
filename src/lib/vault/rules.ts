// The vault's small pure rules: categories, what a file may be, who may see what, and when to warn about expiry.
import { randomBytes } from "node:crypto";
import { daysBetween } from "@/lib/hr/dates";

export const CATEGORY_LABEL = {
  CONTRACT: "Contract", POLICY: "Policy", ID: "ID proof", EDUCATION: "Education", EMPLOYMENT: "Previous employment", BANK: "Bank proof",
  LETTER: "Letter", STATUTORY: "Statutory", BGV: "Background check", ATTENDANCE: "Attendance", OTHER: "Other",
} as const;
export type VaultCat = keyof typeof CATEGORY_LABEL;
export const CATEGORIES = Object.keys(CATEGORY_LABEL) as VaultCat[];
export const isCategory = (v: string): v is VaultCat => Object.prototype.hasOwnProperty.call(CATEGORY_LABEL, v);

/** Personal papers: never shown to the client's own users, whatever anyone ticks. */
export const PERSONAL_CATEGORIES: readonly VaultCat[] = ["ID", "EDUCATION", "EMPLOYMENT", "BANK", "BGV"];

export const canBeClientVisible = (category: VaultCat): boolean => !PERSONAL_CATEGORIES.includes(category);

export const MAX_FILE_BYTES = 4 * 1024 * 1024; // hosting limits request bodies to about 4.5 MB; direct-to-storage upload comes later (T7.3)

export interface FileKind { ext: string; contentType: string; /** Safe to show in the browser page; anything else is only offered as a download. */ inline: boolean }

const startsWith = (b: Uint8Array, sig: number[]): boolean => sig.every((x, i) => b[i] === x);

/** Decides what a file really is from its first bytes (not just its name). Null = not allowed. */
export function detectFile(name: string, bytes: Uint8Array): FileKind | null {
  const ext = (/\.([A-Za-z0-9]{1,5})$/.exec(name)?.[1] ?? "").toLowerCase();
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46])) return { ext: "pdf", contentType: "application/pdf", inline: true };
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47])) return { ext: "png", contentType: "image/png", inline: true };
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return { ext: "jpg", contentType: "image/jpeg", inline: true };
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) {
    if (ext === "docx") return { ext, contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", inline: false };
    if (ext === "xlsx") return { ext, contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", inline: false };
    return null;
  }
  if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0])) {
    if (ext === "doc") return { ext, contentType: "application/msword", inline: false };
    if (ext === "xls") return { ext, contentType: "application/vnd.ms-excel", inline: false };
    return null;
  }
  if (ext === "csv" && !bytes.slice(0, 4096).includes(0)) return { ext, contentType: "text/csv; charset=utf-8", inline: false };
  return null;
}

export const FILE_TYPES_HELP = "PDF, JPG, PNG, Word (docx, doc), Excel (xlsx, xls) or CSV, up to 4 MB";

/** A name safe to put in a header and on disk. */
export function safeFileName(name: string, fallbackExt: string): string {
  const base = name.replace(/^.*[\\/]/, "").replace(/[^\w.\- ()]/g, "").replace(/\s+/g, " ").trim().slice(0, 100);
  return base || `file.${fallbackExt}`;
}

/** Storage key: private, unguessable, and tied to the document and version. */
export const storageKey = (consultancyId: string, docId: string, version: number, ext: string): string => `vault/${consultancyId}/${docId}/v${version}-${randomBytes(6).toString("hex")}.${ext}`;

export type ExpiryState = "none" | "ok" | "soon" | "expired";
export const SOON_DAYS = 30;

export function expiryState(expiresOn: Date | null, today: Date): ExpiryState {
  if (!expiresOn) return "none";
  const d = daysBetween(today, expiresOn);
  return d < 0 ? "expired" : d <= SOON_DAYS ? "soon" : "ok";
}

export const EXPIRY_MILESTONES = [30, 7, 1, 0] as const;
/** Stop reminding this long after a document has expired (one "expired" notice is sent first). */
export const EXPIRED_NOTICE_DAYS = 14;

export interface ExpiryReminder { key: string; title: string }

/**
 * The reminder due for a document that expires in `inDays` days, if any. One per milestone (30, 7, 1 days, the day),
 * and one "has expired" notice in the first two weeks after. A job that missed some days catches up with the nearest.
 */
export function expiryReminder(inDays: number): ExpiryReminder | null {
  if (inDays < 0) return inDays >= -EXPIRED_NOTICE_DAYS ? { key: "expired", title: "has expired" } : null;
  const m = [...EXPIRY_MILESTONES].reverse().find((x) => inDays <= x);
  if (m === undefined) return null;
  return { key: String(m), title: inDays === 0 ? "expires today" : inDays === 1 ? "expires tomorrow" : `expires in ${inDays} days` };
}
