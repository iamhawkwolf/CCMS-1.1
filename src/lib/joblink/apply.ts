// T34: reading what a candidate typed on the public apply form. Pure: the form is untrusted input from anyone on the internet,
// so every value is trimmed, length-limited and checked here before anything is stored.
import type { Checked } from "@/lib/requisition/rules";
import { emailKey, phoneKey } from "@/lib/requisition/stages";

/** Recorded with each consent, so it is clear which wording the person agreed to. Change the version when the wording changes. */
export const CONSENT_VERSION = "job-link-v1";
export const CONSENT_TEXT = "I agree that this consultancy may keep my details and resume, and share them with the employer for this role and for similar roles. I can ask for them to be deleted at any time.";

/** A hidden field no person sees. A bot that fills in every field fills this one too. */
export const HONEYPOT = "website";

export interface ApplicationInput {
  name: string;
  phone: string;
  email: string;
  currentCompany: string | null;
  noticeDays: number | null;
  /** In rupees per year. The form asks in lakhs. */
  expectedCtc: number | null;
}

type Raw = Record<string, FormDataEntryValue | null | undefined>;
const text = (raw: Raw, k: string): string => (typeof raw[k] === "string" ? (raw[k] as string).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim() : "");
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** "12", "12.5" or "12,50,000"-style lakhs into rupees: 12.5 becomes 1250000. Blank is fine; over 1000 lakh is refused (probably typed in rupees). */
export function lakhsToRupees(input: string): Checked<number | null> {
  const t = input.trim().replace(/,/g, "");
  if (t === "") return { ok: true, value: null };
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return { ok: false, error: "Enter your expected pay in lakhs a year, for example 12.5." };
  const lakhs = Number(t);
  if (lakhs > 1000) return { ok: false, error: "That looks like rupees. Enter your expected pay in lakhs a year, for example 12.5." };
  return { ok: true, value: Math.round(lakhs * 100_000) };
}

export function parseApplication(raw: Raw): Checked<ApplicationInput> {
  const name = text(raw, "name");
  if (name.length < 2) return { ok: false, error: "Enter your name." };
  if (name.length > 120) return { ok: false, error: "Your name is too long." };

  const phone = text(raw, "phone");
  if (!phoneKey(phone)) return { ok: false, error: "Enter a phone number with at least 10 digits." };
  if (phone.length > 25) return { ok: false, error: "That phone number is too long." };

  const email = text(raw, "email");
  if (!EMAIL.test(email) || email.length > 160) return { ok: false, error: "Enter a valid email address." };

  const noticeText = text(raw, "noticeDays");
  let noticeDays: number | null = null;
  if (noticeText !== "") {
    const n = Number(noticeText);
    if (!Number.isInteger(n) || n < 0 || n > 365) return { ok: false, error: "Enter your notice period in days, from 0 (can join now) to 365." };
    noticeDays = n;
  }

  const ctc = lakhsToRupees(text(raw, "expectedCtc"));
  if (!ctc.ok) return ctc;

  if (text(raw, "consent") !== "yes") return { ok: false, error: "Please tick the box to agree before you apply." };

  return { ok: true, value: { name, phone, email, currentCompany: text(raw, "currentCompany").slice(0, 120) || null, noticeDays, expectedCtc: ctc.value } };
}

/** The honeypot is filled: pretend all went well and store nothing. */
export const isBot = (raw: Raw): boolean => text(raw, HONEYPOT) !== "";

export { emailKey, phoneKey };

/** What the consultant's review form is prefilled with: the reader's guesses, overridden by what the candidate typed themselves. */
export function mergeIntoExtracted(read: Record<string, unknown>, input: ApplicationInput): Record<string, unknown> {
  return {
    ...read,
    name: input.name,
    phone: input.phone,
    email: input.email,
    ...(input.currentCompany ? { currentCompany: input.currentCompany } : {}),
    ...(input.noticeDays !== null ? { noticeDays: input.noticeDays } : {}),
    ...(input.expectedCtc !== null ? { expectedCtc: input.expectedCtc } : {}),
  };
}

/** Fields the candidate typed, so the reader's "unsure" flags for them no longer apply. */
export const TYPED_FIELDS = ["name", "phone", "email", "currentCompany", "noticeDays", "expectedCtc"] as const;
