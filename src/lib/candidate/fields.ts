// T6: what a candidate record holds, how a typed-in form becomes one, and what happens when the same person turns up again.
// Pure functions only; database code is in services/candidate.ts.
import type { ConsentMethod } from "@prisma/client";
import { emailKey, phoneKey } from "@/lib/requisition/stages";
import { parseSkills, type Checked, type RawForm } from "@/lib/requisition/rules";

export interface CandidateDetails {
  name: string;
  phone: string | null;
  email: string | null;
  currentCompany: string | null;
  location: string | null;
  experienceYears: number | null;
  currentCtc: number | null;
  expectedCtc: number | null;
  noticeDays: number | null;
  skills: string[];
  tags: string[];
}

export const CONSENT_LABEL: Record<ConsentMethod, string> = { WRITTEN: "In writing (signed form)", EMAIL: "By email", WHATSAPP: "On WhatsApp", VERBAL: "Verbally, on a call", ONLINE_FORM: "Online form" };
export const CONSENT_METHODS = Object.keys(CONSENT_LABEL) as ConsentMethod[];

const text = (raw: RawForm, k: string): string => (typeof raw[k] === "string" ? (raw[k] as string).trim() : "");
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** "Payroll, Bengaluru Only" -> ["payroll", "bengaluru-only"]. Lowercase letters, digits, dashes; 20 tags of 30 characters at most. */
export function parseTags(input: string): string[] {
  const out: string[] = [];
  for (const part of input.split(/[,;\n]/)) {
    const t = part.trim().toLowerCase().replace(/[^a-z0-9\s-]/g, "").replace(/\s+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30);
    if (t && !out.includes(t)) out.push(t);
    if (out.length === 20) break;
  }
  return out;
}

export const skillKeys = (skills: string[]): string[] => [...new Set(skills.map((s) => s.toLowerCase()))];

function amount(raw: RawForm, k: string, label: string, max: number, decimals = false): Checked<number | null> {
  const t = text(raw, k);
  if (t === "") return { ok: true, value: null };
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0 || (!decimals && !Number.isInteger(n))) return { ok: false, error: `${label} must be a ${decimals ? "number" : "whole number"}, zero or more.` };
  if (n > max) return { ok: false, error: `${label} looks too large.` };
  return { ok: true, value: decimals ? Math.round(n * 10) / 10 : n };
}

/** The add and edit form. At least one of phone and email is needed (otherwise the person cannot be reached or checked for duplicates); whichever is given must look right. */
export function parseCandidateForm(raw: RawForm): Checked<CandidateDetails> {
  const name = text(raw, "name");
  if (name.length < 2) return { ok: false, error: "Enter the candidate's name." };
  if (name.length > 120) return { ok: false, error: "The name is too long." };

  const phone = text(raw, "phone");
  if (phone && !phoneKey(phone)) return { ok: false, error: "The phone number needs at least 10 digits." };
  const email = text(raw, "email");
  if (email && !EMAIL.test(email)) return { ok: false, error: "The email address does not look right." };

  const exp = amount(raw, "experienceYears", "Experience", 60, true);
  if (!exp.ok) return exp;
  const cur = amount(raw, "currentCtc", "Current CTC", 1_000_000_000);
  if (!cur.ok) return cur;
  const want = amount(raw, "expectedCtc", "Expected CTC", 1_000_000_000);
  if (!want.ok) return want;
  const notice = amount(raw, "noticeDays", "Notice period", 365);
  if (!notice.ok) return notice;
  if (!phone && !email) return { ok: false, error: "Enter a phone number or an email (at least one), so the person can be reached and checked for duplicates." };

  return {
    ok: true,
    value: {
      name,
      phone: phone || null,
      email: email || null,
      currentCompany: text(raw, "currentCompany").slice(0, 120) || null,
      location: text(raw, "location").slice(0, 120) || null,
      experienceYears: exp.value,
      currentCtc: cur.value,
      expectedCtc: want.value,
      noticeDays: notice.value,
      skills: parseSkills(text(raw, "skills")),
      tags: parseTags(text(raw, "tags")),
    },
  };
}

export interface CandidateLike extends CandidateDetails { consentAt?: Date | null; consentMethod?: ConsentMethod | null; doNotSubmit?: boolean; doNotSubmitReason?: string | null }

/** Keys the database stores next to the typed values. */
export const keysOf = (d: Pick<CandidateDetails, "phone" | "email" | "skills">) => ({ phoneKey: phoneKey(d.phone), emailKey: emailKey(d.email), skillKeys: skillKeys(d.skills) });

/**
 * The same person is submitted again with newer details. Newer non-empty values win for things that change over time;
 * the name stays as first recorded; skills accumulate. Returns only what changes, or null when nothing does.
 */
export function refreshFromSubmission(existing: CandidateDetails, incoming: Partial<CandidateDetails>): Partial<CandidateDetails> | null {
  const patch: Partial<CandidateDetails> = {};
  for (const k of ["phone", "email", "currentCompany", "location", "experienceYears", "currentCtc", "expectedCtc", "noticeDays"] as const) {
    const v = incoming[k];
    if (v !== null && v !== undefined && v !== existing[k]) (patch as Record<string, unknown>)[k] = v;
  }
  const extra = (incoming.skills ?? []).filter((s) => !existing.skills.some((e) => e.toLowerCase() === s.toLowerCase()));
  if (extra.length) patch.skills = [...existing.skills, ...extra];
  return Object.keys(patch).length ? patch : null;
}

// ---- Consent (T6.8) -----------------------------------------------------------------------------------------

/** How and when the person agreed. The date cannot be in the future (a day of slack for time zones). */
export function checkConsent(raw: RawForm, now: Date): Checked<{ method: ConsentMethod; at: Date; note: string | null }> {
  const method = text(raw, "method") as ConsentMethod;
  if (!CONSENT_METHODS.includes(method)) return { ok: false, error: "Choose how the candidate gave consent." };
  const date = text(raw, "date");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`)) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) return { ok: false, error: "Enter the date consent was given." };
  const at = new Date(`${date}T00:00:00Z`);
  if (at.getTime() > now.getTime() + 86_400_000) return { ok: false, error: "The consent date cannot be in the future." };
  return { ok: true, value: { method, at, note: text(raw, "note").slice(0, 300) || null } };
}
