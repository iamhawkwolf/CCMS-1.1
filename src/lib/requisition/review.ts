// T9: how a client's review is checked, when a client is chased, and the consultant's tracker. Pure functions.
import type { ProfileStage } from "@prisma/client";
import { ageDays, type Checked } from "./rules";
import { STAGES, STAGE_LABEL, type Stage } from "./stages";

// ---- Rejection reasons (T9.2) ----------------------------------------------------------------------------

export const REJECTION_REASONS = [
  { key: "SALARY", label: "Expects more than we can pay" },
  { key: "EXPERIENCE", label: "Not enough experience" },
  { key: "OVERQUALIFIED", label: "Too senior for the role" },
  { key: "SKILLS", label: "Skills do not match" },
  { key: "NOTICE", label: "Notice period is too long" },
  { key: "LOCATION", label: "Location does not suit" },
  { key: "FIT", label: "Not a good fit for the team" },
  { key: "FILLED", label: "The position is filled" },
  { key: "OTHER", label: "Another reason (explain below)" },
] as const;
export type RejectionReason = (typeof REJECTION_REASONS)[number]["key"];
export const reasonLabel = (key: string | null | undefined): string | null => REJECTION_REASONS.find((r) => r.key === key)?.label ?? null;

export const MAX_COMMENT = 500;
export const MAX_THREAD_COMMENT = 1000;

export interface ReviewInput { to: string; reason: string | null; comment: string | null }
export interface CheckedReview { to: "SHORTLISTED" | "REJECTED" | "INTERVIEW_SCHEDULED"; reason: RejectionReason | null; comment: string | null }

/** A client's decision on a candidate. A rejection needs a reason from the list, and "another reason" needs words. */
export function checkClientReview(i: ReviewInput): Checked<CheckedReview> {
  const comment = (i.comment ?? "").trim().slice(0, MAX_COMMENT) || null;
  if (i.to !== "SHORTLISTED" && i.to !== "REJECTED" && i.to !== "INTERVIEW_SCHEDULED") return { ok: false, error: "That action is not available." };
  if (i.to !== "REJECTED") return { ok: true, value: { to: i.to, reason: null, comment } };
  const reason = REJECTION_REASONS.find((r) => r.key === i.reason)?.key;
  if (!reason) return { ok: false, error: "Choose a reason for rejecting, so your consultant can find a better match." };
  if (reason === "OTHER" && (comment ?? "").length < 3) return { ok: false, error: "Please say in a few words why." };
  return { ok: true, value: { to: "REJECTED", reason, comment } };
}

// ---- Chasing a client who has not reviewed (T9.4) -------------------------------------------------------

export type ChaseStep = "none" | "first" | "second" | "escalate";

/**
 * A profile waiting for review (stage SUBMITTED) is chased at N, 2N and 3N days: a reminder, a second reminder, then the admin
 * is told. `sent` is how many chasers have already gone for it, so a missed day never repeats or skips one, and a long wait
 * produces only the next step, not the whole backlog.
 */
export function chaseStep(daysWaiting: number, n: number, sent: number): ChaseStep {
  const every = Math.max(1, Math.floor(n));
  if (sent <= 0 && daysWaiting >= every) return "first";
  if (sent === 1 && daysWaiting >= 2 * every) return "second";
  if (sent === 2 && daysWaiting >= 3 * every) return "escalate";
  return "none";
}

/** How many chasers a step brings the count to. */
export const sentAfter = (step: ChaseStep): number => ({ none: 0, first: 1, second: 2, escalate: 3 })[step];

// ---- The consultant's tracker (T9.5, T9.6) ----------------------------------------------------------------

export interface TrackerProfile { id: string; stage: ProfileStage; submittedAt: Date; name: string }
export interface Tracker {
  /** Candidates per stage, in pipeline order (rejected last). */
  counts: Array<{ stage: Stage; label: string; n: number }>;
  awaiting: Array<{ id: string; name: string; days: number }>;
  oldestAwaitingDays: number | null;
}

export function trackerSummary(profiles: TrackerProfile[], now: Date): Tracker {
  const counts = STAGES.map((stage) => ({ stage, label: STAGE_LABEL[stage], n: profiles.filter((p) => p.stage === stage).length }));
  const awaiting = profiles.filter((p) => p.stage === "SUBMITTED").map((p) => ({ id: p.id, name: p.name, days: ageDays(p.submittedAt, null, now) })).sort((a, b) => b.days - a.days || a.name.localeCompare(b.name));
  return { counts, awaiting, oldestAwaitingDays: awaiting[0]?.days ?? null };
}

export const daysWaiting = (submittedAt: Date, now: Date): number => ageDays(submittedAt, null, now);

export function checkThreadComment(body: string | null | undefined): Checked<string> {
  const t = (body ?? "").trim();
  if (t.length < 2) return { ok: false, error: "Write your comment first." };
  return { ok: true, value: t.slice(0, MAX_THREAD_COMMENT) };
}
