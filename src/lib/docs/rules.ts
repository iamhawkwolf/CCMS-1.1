// Small pure rules for documents: checking typed values, link lifetimes and file names.
import { parseAmount } from "./format";
import type { FieldDef } from "./fields";

export const MAX_VALUE_LENGTH = 2000;

/** Checks one typed value against its field type. Returns an error message, or null when fine (or empty: required-ness is checked elsewhere). */
export function checkValue(def: FieldDef, raw: string): string | null {
  const v = raw.trim();
  if (v === "") return null;
  if (v.length > MAX_VALUE_LENGTH) return `Too long (the limit is ${MAX_VALUE_LENGTH} characters)`;
  if (def.type === "date") {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    if (!m) return "Enter a date";
    const d = new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!));
    if (d.getUTCMonth() !== +m[2]! - 1 || +m[1]! < 1900 || +m[1]! > 2200) return "That is not a real date";
  }
  if (def.type === "money" && parseAmount(v) === null) return "Enter an amount in rupees, like 1200000";
  if (def.type === "number" && !/^\d{1,6}$/.test(v)) return "Enter a whole number";
  if (def.type !== "longtext" && /\n/.test(v)) return "Use one line";
  return null;
}

/** Control characters (except line breaks in long text) are dropped; the PDF font cannot draw them. */
export const cleanValue = (raw: string, multiline: boolean): string => raw.replace(multiline ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g : /[\u0000-\u001f\u007f]/g, " ").trim();

export const LINK_DAY_CHOICES = [1, 7, 30] as const;
export const linkExpiry = (now: Date, days: number): Date => new Date(now.getTime() + days * 24 * 60 * 60_000);

export type LinkState = "active" | "expired" | "revoked";
export function linkState(l: { expiresAt: Date; revokedAt: Date | null }, now: Date): LinkState {
  if (l.revokedAt) return "revoked";
  return l.expiresAt.getTime() <= now.getTime() ? "expired" : "active";
}

/** A download name that is safe in a header and in a file system. */
export function pdfFileName(...parts: string[]): string {
  const base = parts.join(" - ").replace(/[^\w.\- ()]/g, "").replace(/\s+/g, " ").trim().slice(0, 90) || "document";
  return `${base}.pdf`;
}
