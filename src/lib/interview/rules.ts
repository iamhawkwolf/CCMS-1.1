// T10: interview rules. Pure functions: reading the schedule form (times are Indian time), the panel list, which reminders are
// due, what a status allows, and what a round's feedback does to the candidate's stage.
import type { InterviewStatus } from "@prisma/client";
import { REJECTION_REASONS, type RejectionReason } from "@/lib/requisition/review";
import { isWebUrl } from "@/lib/resume/file";
import type { Checked, RawForm } from "@/lib/requisition/rules";

export const MODES = ["VIDEO", "PHONE", "ONSITE"] as const;
export type Mode = (typeof MODES)[number];
export const MODE_LABEL: Record<Mode, string> = { VIDEO: "Video call", PHONE: "Phone call", ONSITE: "In person" };

export const STATUS_LABEL: Record<InterviewStatus, string> = {
  AWAITING_SLOT: "Waiting for the candidate to pick a time",
  SCHEDULED: "Scheduled",
  COMPLETED: "Done",
  CANCELLED: "Cancelled",
  NO_SHOW_CANDIDATE: "Candidate did not come",
  NO_SHOW_PANEL: "Panel did not come",
};

/** Times are typed and shown in India time; stored as UTC. */
const IST = "+05:30";

/** "2026-12-12T15:30" typed in a date-time box (India time) -> the instant it means. Null for anything that is not a real time. */
export function parseIstDateTime(v: string | null | undefined): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec((v ?? "").trim());
  if (!m) return null;
  const d = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00${IST}`);
  if (Number.isNaN(d.getTime())) return null;
  // A time like 2026-02-31 would roll over into March: reject it instead of quietly moving it.
  const back = new Date(d.getTime() + 330 * 60_000).toISOString();
  return back.startsWith(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}`) ? d : null;
}

export const fmtIst = (d: Date): string => d.toLocaleString("en-IN", { weekday: "short", day: "2-digit", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });

export interface PanelMember { name: string; email: string }
const EMAIL = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]{2,}$/;

/** One per line: "Ravi Kumar <ravi@acme.example>" or just an address. Up to 8. */
export function parsePanel(input: string): Checked<PanelMember[]> {
  const out: PanelMember[] = [];
  for (const raw of input.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const m = /^(.*?)\s*<([^>]+)>$/.exec(raw);
    const email = (m ? m[2]! : raw).trim().toLowerCase();
    const name = (m ? m[1]!.trim() : "").slice(0, 80) || email.split("@")[0]!;
    if (!EMAIL.test(email)) return { ok: false, error: `"${raw.slice(0, 60)}" is not a valid email address for the panel.` };
    if (!out.some((p) => p.email === email)) out.push({ name, email });
  }
  if (out.length > 8) return { ok: false, error: "A panel can have up to 8 people." };
  return { ok: true, value: out };
}

export interface ScheduleDetails {
  scheduledAt: Date;
  durationMins: number;
  mode: Mode;
  location: string | null;
  meetingLink: string | null;
  roundName: string | null;
  panel: PanelMember[];
}

const text = (raw: RawForm, k: string, max: number): string => (typeof raw[k] === "string" ? (raw[k] as string).trim().slice(0, max) : "");

/** The details every way of arranging an interview needs, except the time(s) for a booking, which are read by readSlots. */
export function parseDetails(raw: RawForm): Checked<Omit<ScheduleDetails, "scheduledAt">> {
  const mode = text(raw, "mode", 10) as Mode;
  if (!(MODES as readonly string[]).includes(mode)) return { ok: false, error: "Choose video, phone or in person." };
  const duration = Number(text(raw, "durationMins", 4) || 45);
  if (!Number.isInteger(duration) || duration < 15 || duration > 480) return { ok: false, error: "The length must be between 15 minutes and 8 hours." };
  const link = text(raw, "meetingLink", 300);
  if (link && !(isWebUrl(link) && link.toLowerCase().startsWith("https://"))) return { ok: false, error: "The video link must start with https://" };
  if (mode === "VIDEO" && !link) return { ok: false, error: "Add the video link (Google Meet, Teams or Zoom)." };
  const location = text(raw, "location", 200);
  if (mode === "ONSITE" && !location) return { ok: false, error: "Add where the interview will be." };
  const panel = parsePanel(typeof raw.panel === "string" ? (raw.panel as string).slice(0, 2000) : "");
  if (!panel.ok) return panel;
  return { ok: true, value: { durationMins: duration, mode, location: location || null, meetingLink: link || null, roundName: text(raw, "roundName", 60) || null, panel: panel.value } };
}

/** A single time, which must be in the future (a minute of slack for a slow form). */
export function parseWhen(raw: RawForm, now: Date, key = "scheduledAt"): Checked<Date> {
  const d = parseIstDateTime(typeof raw[key] === "string" ? (raw[key] as string) : "");
  if (!d) return { ok: false, error: "Enter the date and time of the interview." };
  if (d.getTime() < now.getTime() - 60_000) return { ok: false, error: "That time has already passed." };
  return { ok: true, value: d };
}

/** Slots the client or consultant offers: 1 to 6 distinct future times. Blank boxes are ignored. */
export function readSlots(raw: RawForm, now: Date): Checked<Date[]> {
  const out: Date[] = [];
  for (let i = 1; i <= 6; i++) {
    const v = typeof raw[`slot${i}`] === "string" ? (raw[`slot${i}`] as string).trim() : "";
    if (!v) continue;
    const d = parseIstDateTime(v);
    if (!d) return { ok: false, error: `Slot ${i} is not a valid date and time.` };
    if (d.getTime() < now.getTime()) return { ok: false, error: `Slot ${i} has already passed.` };
    if (!out.some((x) => x.getTime() === d.getTime())) out.push(d);
  }
  return out.length ? { ok: true, value: out.sort((a, b) => a.getTime() - b.getTime()) } : { ok: false, error: "Offer at least one time." };
}

// ---- Reminders (T10.4) -----------------------------------------------------------------------------------

export type ReminderBucket = "day" | "hour" | null;

/**
 * One reminder the day before and one about an hour before. The job runs hourly, so "day" covers 3 to 24 hours ahead and "hour" the
 * last 90 minutes. Each fires once per person because the job's dedupe key includes the bucket. A late booking that is already
 * inside a window gets that window's reminder straight away; it never gets a reminder for a time that has passed.
 */
export function reminderBucket(now: Date, at: Date): ReminderBucket {
  const hours = (at.getTime() - now.getTime()) / 3_600_000;
  if (hours <= 0) return null;
  if (hours <= 1.5) return "hour";
  if (hours <= 24 && hours > 3) return "day";
  return null;
}

// ---- Status changes (T10.3, T10.8) --------------------------------------------------------------------------

/** Can the interview still be moved or cancelled? Only while it has not happened or been closed. */
export const isOpen = (s: InterviewStatus): boolean => s === "AWAITING_SLOT" || s === "SCHEDULED";

export function checkReason(reason: string | null | undefined, what: string): Checked<string> {
  const r = (reason ?? "").trim();
  return r.length >= 3 ? { ok: true, value: r.slice(0, 300) } : { ok: false, error: `Say why the interview is ${what}, so everyone is told the same thing.` };
}

// ---- Feedback (T10.6, T10.7) -----------------------------------------------------------------------------

export const RECOMMENDATIONS = [
  { key: "ADVANCE", label: "Move to the next round" },
  { key: "HOLD", label: "Keep warm, undecided" },
  { key: "OFFER", label: "Make an offer" },
  { key: "REJECT", label: "Do not proceed" },
] as const;
export type Recommendation = (typeof RECOMMENDATIONS)[number]["key"];

export interface Feedback { rating: number; strengths: string | null; concerns: string | null; recommendation: Recommendation; reason: RejectionReason | null }

export function checkFeedback(raw: RawForm): Checked<Feedback> {
  const rating = Number(text(raw, "rating", 2));
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return { ok: false, error: "Give a rating from 1 to 5." };
  const rec = RECOMMENDATIONS.find((r) => r.key === text(raw, "recommendation", 10))?.key;
  if (!rec) return { ok: false, error: "Choose a recommendation." };
  const strengths = text(raw, "strengths", 1000) || null;
  const concerns = text(raw, "concerns", 1000) || null;
  let reason: RejectionReason | null = null;
  if (rec === "REJECT") {
    reason = REJECTION_REASONS.find((r) => r.key === text(raw, "reason", 20))?.key ?? null;
    if (!reason) return { ok: false, error: "Choose a reason for not proceeding." };
    if (reason === "OTHER" && (concerns ?? "").length < 3) return { ok: false, error: "Please say in the concerns box why." };
  }
  return { ok: true, value: { rating, strengths, concerns, recommendation: rec, reason } };
}

/** What a round's recommendation does to the candidate's stage: a rejection or an offer moves it; the rest leave it for the consultant. */
export function stageAfterFeedback(rec: Recommendation): "REJECTED" | "OFFERED" | null {
  return rec === "REJECT" ? "REJECTED" : rec === "OFFER" ? "OFFERED" : null;
}

export const nextRound = (existing: Array<{ round: number }>): number => existing.reduce((m, i) => Math.max(m, i.round), 0) + 1;

/** Counts for the no-show line in reports (T10.8). */
export function noShowCounts(rows: Array<{ status: InterviewStatus }>): { candidate: number; panel: number; held: number } {
  return { candidate: rows.filter((r) => r.status === "NO_SHOW_CANDIDATE").length, panel: rows.filter((r) => r.status === "NO_SHOW_PANEL").length, held: rows.filter((r) => r.status === "COMPLETED").length };
}
