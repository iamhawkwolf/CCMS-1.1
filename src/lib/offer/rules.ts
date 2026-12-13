// T11: offers. The form, the CTC breakup, what status can follow what, when an offer lapses, joining reminders and the
// replacement guarantee. Pure functions.
import type { JoiningStatus, OfferStatus } from "@prisma/client";
import { daysUntil } from "@/lib/time";
import type { Checked, RawForm } from "@/lib/requisition/rules";

/** What staff do next with an offer in each state, in plain words. The action itself is on the requisition page, under the candidate. */
export function nextStep(status: OfferStatus, joining: string): string | null {
  switch (status) {
    case "DRAFT": case "CHANGES_REQUESTED": return "Make the letter, then send it to the candidate (or to the client to approve first)";
    case "PENDING_APPROVAL": return "Waiting for the client to approve";
    case "APPROVED": return "Send it to the candidate";
    case "SENT": return "Mark it accepted when the candidate says yes";
    case "ACCEPTED": return joining === "JOINED" || joining === "DID_NOT_JOIN" ? null : "Record when they join";
    default: return null;
  }
}

export const STATUS_LABEL: Record<OfferStatus, string> = {
  DRAFT: "Draft",
  PENDING_APPROVAL: "With the client for approval",
  CHANGES_REQUESTED: "The client asked for changes",
  APPROVED: "Approved by the client",
  SENT: "Sent to the candidate",
  ACCEPTED: "Accepted",
  DECLINED: "Declined",
  LAPSED: "Lapsed",
  WITHDRAWN: "Withdrawn",
};
export const JOINING_LABEL: Record<JoiningStatus, string> = { PENDING: "Not confirmed", CONFIRMED: "Joining confirmed", JOINED: "Joined", DID_NOT_JOIN: "Did not join" };

/** Which statuses an offer may move to from where it is. Anything not listed is refused. */
const NEXT: Record<OfferStatus, readonly OfferStatus[]> = {
  // A draft may go to the client for approval, or skip that when the client has already chosen the candidate (the consultant then sends it).
  DRAFT: ["PENDING_APPROVAL", "APPROVED", "WITHDRAWN"],
  PENDING_APPROVAL: ["APPROVED", "CHANGES_REQUESTED", "WITHDRAWN"],
  CHANGES_REQUESTED: ["DRAFT", "PENDING_APPROVAL", "APPROVED", "WITHDRAWN"],
  APPROVED: ["SENT", "DRAFT", "WITHDRAWN"],
  SENT: ["ACCEPTED", "DECLINED", "LAPSED", "WITHDRAWN"],
  ACCEPTED: ["WITHDRAWN"],
  DECLINED: [],
  LAPSED: ["DRAFT"],
  WITHDRAWN: [],
};
export const canMoveOffer = (from: OfferStatus, to: OfferStatus): boolean => NEXT[from].includes(to);
/** The letter and the numbers may be edited only before the client has approved them. */
export const isEditable = (s: OfferStatus): boolean => s === "DRAFT" || s === "CHANGES_REQUESTED" || s === "LAPSED";
/** Still in play: a new offer to the same candidate must wait until it is over. */
export const isLive = (s: OfferStatus): boolean => !(["DECLINED", "LAPSED", "WITHDRAWN"] as OfferStatus[]).includes(s);

// ---- The CTC breakup (T11.1) ----------------------------------------------------------------------------------

export interface Component { name: string; annual: number }

/** A common split: basic 40%, house rent allowance half of basic, the rest as special allowance. Always adds up exactly. */
export function suggestBreakup(ctc: number): Component[] {
  const basic = Math.round(ctc * 0.4);
  const hra = Math.round(basic / 2);
  return [{ name: "Basic", annual: basic }, { name: "House rent allowance", annual: hra }, { name: "Special allowance", annual: ctc - basic - hra }];
}

export const breakupText = (c: Component[]): string => c.map((x) => `${x.name}: ${x.annual}`).join("\n");

/** One part per line: "Basic: 480000" or "Basic 480000". The parts must add up to the CTC exactly. */
export function parseBreakup(input: string, ctc: number): Checked<Component[]> {
  const out: Component[] = [];
  for (const raw of input.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const m = /^(.+?)\s*[:=\-]?\s*(?:₹|rs\.?\s*)?([\d,]+(?:\.\d+)?)$/i.exec(raw);
    if (!m) return { ok: false, error: `"${raw.slice(0, 50)}": write each part as "Name: amount a year".` };
    const annual = Math.round(Number(m[2]!.replace(/,/g, "")));
    if (!Number.isFinite(annual) || annual <= 0) return { ok: false, error: `The amount for "${m[1]!.trim()}" must be more than zero.` };
    out.push({ name: m[1]!.trim().slice(0, 60), annual });
  }
  if (out.length > 15) return { ok: false, error: "Use up to 15 parts." };
  const sum = out.reduce((a, c) => a + c.annual, 0);
  if (sum !== ctc) return { ok: false, error: `The parts add up to ₹${sum.toLocaleString("en-IN")} but the CTC is ₹${ctc.toLocaleString("en-IN")} (${sum > ctc ? "over" : "short"} by ₹${Math.abs(sum - ctc).toLocaleString("en-IN")}).` };
  return { ok: true, value: out };
}

// ---- The form (T11.1) ----------------------------------------------------------------------------------------

export interface OfferDetails {
  designation: string;
  department: string | null;
  location: string | null;
  reportingTo: string | null;
  probationMonths: number | null;
  noticeDays: number | null;
  candidateAddress: string | null;
  ctc: number;
  breakup: Component[];
  joiningDate: string;
  validUntil: string;
  guaranteeDays: number;
}

const text = (raw: RawForm, k: string, max: number): string => (typeof raw[k] === "string" ? (raw[k] as string).trim().slice(0, max) : "");
const isoDate = (s: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);
const num = (raw: RawForm, k: string, label: string, min: number, max: number): Checked<number | null> => {
  const t = text(raw, k, 12);
  if (!t) return { ok: true, value: null };
  const n = Number(t);
  return Number.isInteger(n) && n >= min && n <= max ? { ok: true, value: n } : { ok: false, error: `${label} must be a whole number from ${min} to ${max}.` };
};

export function parseOfferForm(raw: RawForm, todayIso: string): Checked<OfferDetails> {
  const designation = text(raw, "designation", 120);
  if (designation.length < 2) return { ok: false, error: "Enter the designation being offered." };
  const ctcN = Number(text(raw, "ctc", 12));
  if (!Number.isInteger(ctcN) || ctcN < 1000 || ctcN > 1_000_000_000) return { ok: false, error: "Enter the annual CTC in rupees (a whole number)." };
  const joiningDate = text(raw, "joiningDate", 10);
  const validUntil = text(raw, "validUntil", 10);
  if (!isoDate(joiningDate)) return { ok: false, error: "Enter the date of joining." };
  if (!isoDate(validUntil)) return { ok: false, error: "Enter the last day the offer is open." };
  if (validUntil < todayIso) return { ok: false, error: "The offer cannot be open until a day that has passed." };
  if (joiningDate < todayIso) return { ok: false, error: "The joining date has already passed." };
  if (joiningDate < validUntil) return { ok: false, error: "The joining date should not be before the last day to accept." };
  const probation = num(raw, "probationMonths", "Probation", 0, 24);
  if (!probation.ok) return probation;
  const notice = num(raw, "noticeDays", "Notice period", 0, 365);
  if (!notice.ok) return notice;
  const guarantee = num(raw, "guaranteeDays", "The guarantee", 0, 365);
  if (!guarantee.ok) return guarantee;
  const breakupText = text(raw, "breakup", 2000);
  const breakup = breakupText ? parseBreakup(breakupText, ctcN) : ({ ok: true, value: suggestBreakup(ctcN) } as const);
  if (!breakup.ok) return breakup;
  return {
    ok: true,
    value: {
      designation, ctc: ctcN, breakup: breakup.value, joiningDate, validUntil, guaranteeDays: guarantee.value ?? 90,
      department: text(raw, "department", 80) || null, location: text(raw, "location", 120) || null, reportingTo: text(raw, "reportingTo", 80) || null,
      probationMonths: probation.value, noticeDays: notice.value, candidateAddress: text(raw, "candidateAddress", 400) || null,
    },
  };
}

// ---- Lapsing (T11.4) -----------------------------------------------------------------------------------------

export type ExpiryStep = "none" | "remind" | "lapse";

/** A sent offer: a reminder in its last two days (today included), and it lapses the morning after its last day. */
export function expiryStep(status: OfferStatus, validUntil: Date, now: Date): ExpiryStep {
  if (status !== "SENT") return "none";
  const days = daysUntil(validUntil, now);
  if (days < 0) return "lapse";
  return days <= 2 ? "remind" : "none";
}

// ---- Joining (T11.5) and the guarantee (T11.6) ----------------------------------------------------------------

export type JoiningBucket = "week" | "day" | null;

/** Accepted and not yet joined: a reminder about a week before and another on the day before (or the day itself). */
export function joiningBucket(joiningDate: Date, now: Date): JoiningBucket {
  const days = daysUntil(joiningDate, now);
  if (days < 0) return null;
  if (days <= 1) return "day";
  return days <= 7 ? "week" : null;
}

/** The last day of the guarantee: the joining day plus the guarantee days. */
export function guaranteeEnd(joinedOn: Date, days: number): Date {
  return new Date(Date.UTC(joinedOn.getUTCFullYear(), joinedOn.getUTCMonth(), joinedOn.getUTCDate() + days));
}

/** Leaving on or before the last day of the guarantee earns the client a replacement. */
export const withinGuarantee = (exit: Date, endsOn: Date | null): boolean => !!endsOn && exit.getTime() <= endsOn.getTime();

export function checkOutcome(kind: "decline" | "counter" | "left" | "nojoin", note: string | null | undefined): Checked<string> {
  const t = (note ?? "").trim();
  const need = { decline: "Say why you are declining, so we can pass it on.", counter: "Say what you would like to change.", left: "Say why they left.", nojoin: "Say why they did not join." }[kind];
  return t.length >= 3 ? { ok: true, value: t.slice(0, 500) } : { ok: false, error: need };
}
