// T10: arranging interviews. The rules are in lib/interview/*; this file loads, writes and tells people.
//
// Who may do what: staff with `requisitions.manage` for the client's requisitions arrange, move and cancel; the client's own
// users offer times and give feedback from the portal; a candidate holding a signed link picks a time (no login). Every function
// starts from the interview's profile's requisition, so the consultancy and the client are always checked.
import type { Interview, InterviewStatus, Plan, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { signToken, verifyToken } from "@/lib/auth/tokens";
import { emailBaseUrl } from "@/lib/email/base-url";
import { queueSafely } from "@/lib/notify";
import { moveProfile } from "@/lib/services/requisition";
import { notifyTeam } from "@/lib/services/team-notify";
import { addProfileComment } from "@/lib/services/client-review";
import { fmtIst, isOpen, nextRound, stageAfterFeedback, type Feedback, type PanelMember, type ScheduleDetails } from "@/lib/interview/rules";

export interface Actor { consultancyId: string; plan: Plan; userId: string; name: string }
type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

export const interviewLink = (base: string, id: string): string => `${base}/i/${signToken("booking", id)}`;

export function panelOf(v: Prisma.JsonValue | null): PanelMember[] {
  if (!Array.isArray(v)) return [];
  const out: PanelMember[] = [];
  for (const x of v) {
    if (x && typeof x === "object" && !Array.isArray(x) && typeof x.email === "string") out.push({ name: String(x.name ?? ""), email: x.email });
  }
  return out;
}

const profileSelect = { id: true, name: true, stage: true, phone: true, email: true, requisition: { select: { id: true, title: true, clientId: true, consultancyId: true, ownerId: true, status: true, client: { select: { name: true } } } } } satisfies Prisma.ProfileSelect;

/** One interview the person may act on: in their consultancy, and for staff only at a client they can see (callers check that). */
export async function loadInterview(consultancyId: string, id: string) {
  const i = await db.interview.findFirst({ where: { id, profile: { requisition: { consultancyId } } }, include: { profile: { select: profileSelect }, slots: { orderBy: { startsAt: "asc" } } } });
  return i;
}
export type LoadedInterview = NonNullable<Awaited<ReturnType<typeof loadInterview>>>;

// ---- Telling people ----------------------------------------------------------------------------------------

/**
 * Tells the candidate (email and WhatsApp) and the panel (email) something about the interview. `tag` makes each message unique per
 * change (a second reschedule is a new message, a repeated click is not).
 */
async function tell(a: Pick<Actor, "plan">, i: LoadedInterview, message: string, tag: string, opts: { panel?: boolean; candidate?: boolean } = {}): Promise<void> {
  const base = await emailBaseUrl();
  if (!base) return;
  const req = i.profile.requisition;
  const consultancy = await db.consultancy.findUnique({ where: { id: req.consultancyId }, select: { name: true } });
  const href = `/i/${signToken("booking", i.id)}`;
  const common = { consultancyId: req.consultancyId, plan: a.plan, clientId: req.clientId };
  const key = (who: string) => `iv:${i.id}:${i.rescheduleCount}:${tag}:${who}`;
  if (opts.candidate !== false) {
    const payload = { role: req.title, message, consultancy: consultancy?.name ?? "", href, who: null };
    if (i.profile.email) await queueSafely({ ...common, channel: "EMAIL", to: i.profile.email, template: "interview_update", payload, dedupeKey: key(`e:${i.profile.email.toLowerCase()}`) });
    if (i.profile.phone) await queueSafely({ ...common, channel: "WHATSAPP", to: i.profile.phone, template: "interview_update", payload: { consultancy: consultancy?.name ?? "", role: req.title, message, link: `${base}${href}` }, dedupeKey: key(`w:${i.profile.phone.replace(/\D/g, "")}`) });
  }
  if (opts.panel !== false) {
    for (const m of panelOf(i.panel)) await queueSafely({ ...common, channel: "EMAIL", to: m.email, template: "interview_update", payload: { role: req.title, message, consultancy: consultancy?.name ?? "", href, who: i.profile.name }, dedupeKey: key(`p:${m.email}`) });
  }
}
export { tell as tellInterviewPeople };

const when = (i: { scheduledAt: Date | null }): string => (i.scheduledAt ? fmtIst(i.scheduledAt) : "a time to be agreed");

// ---- Arranging (T10.1, T10.2) -------------------------------------------------------------------------------

async function ensureInterviewStage(a: Actor, profile: LoadedInterview["profile"] | { id: string; stage: string; requisition: { clientId: string } }, actorId: string | null): Promise<Result> {
  if (profile.stage === "INTERVIEW_SCHEDULED") return { ok: true };
  if (profile.stage !== "SUBMITTED" && profile.stage !== "SHORTLISTED") return { ok: false, error: "This candidate is past the interview stage, or was rejected." };
  const res = await moveProfile(profile.id, "INTERVIEW_SCHEDULED", { actorId, consultancyId: a.consultancyId, plan: a.plan, clientId: profile.requisition.clientId, comment: "Interview arranged" });
  return res.ok ? { ok: true } : { ok: false, error: res.error ?? "Could not move the candidate to interview." };
}

async function profileFor(a: Actor, profileId: string, clientId?: string) {
  return db.profile.findFirst({ where: { id: profileId, requisition: { consultancyId: a.consultancyId, ...(clientId ? { clientId } : {}) } }, select: profileSelect });
}

/** T10.1: schedule a round at a fixed time. */
export async function scheduleInterview(a: Actor, profileId: string, d: ScheduleDetails, send: boolean): Promise<Result<{ id: string }>> {
  const p = await profileFor(a, profileId);
  if (!p) return { ok: false, error: "That candidate was not found." };
  if (p.requisition.status !== "OPEN") return { ok: false, error: "The requisition is not open." };
  const moved = await ensureInterviewStage(a, p, a.userId);
  if (!moved.ok) return moved;
  const rounds = await db.interview.findMany({ where: { profileId }, select: { round: true } });
  const created = await db.interview.create({ data: { profileId, scheduledAt: d.scheduledAt, durationMins: d.durationMins, mode: d.mode, location: d.location, meetingLink: d.meetingLink, roundName: d.roundName, panel: d.panel as unknown as Prisma.InputJsonValue, status: "SCHEDULED", round: nextRound(rounds), createdById: a.userId, events: { create: { kind: "CREATED", actorId: a.userId } } } });
  await audit(a.consultancyId, a.userId, "interview.schedule", "Interview", created.id, { profileId });
  if (send) {
    const full = await loadInterview(a.consultancyId, created.id);
    if (full) await tell(a, full, `is on ${when(full)}`, "invite");
  }
  return { ok: true, id: created.id };
}

/** T10.2: offer several times; the candidate picks one on the booking page. `clientId` is set when a client user offers them. */
export async function offerSlots(a: Actor, profileId: string, d: Omit<ScheduleDetails, "scheduledAt">, slots: Date[], opts: { clientId?: string; send: boolean }): Promise<Result<{ id: string }>> {
  const p = await profileFor(a, profileId, opts.clientId);
  if (!p) return { ok: false, error: "That candidate was not found." };
  if (p.requisition.status !== "OPEN") return { ok: false, error: "The requisition is not open." };
  if (await db.interview.findFirst({ where: { profileId, status: "AWAITING_SLOT" }, select: { id: true } })) return { ok: false, error: "Times have already been offered for this candidate and nobody has picked one yet." };
  const moved = await ensureInterviewStage(a, p, a.userId);
  if (!moved.ok) return moved;
  const rounds = await db.interview.findMany({ where: { profileId }, select: { round: true } });
  const created = await db.interview.create({ data: { profileId, scheduledAt: null, durationMins: d.durationMins, mode: d.mode, location: d.location, meetingLink: d.meetingLink, roundName: d.roundName, panel: d.panel as unknown as Prisma.InputJsonValue, status: "AWAITING_SLOT", round: nextRound(rounds), createdById: a.userId, slots: { create: slots.map((startsAt) => ({ startsAt })) }, events: { create: { kind: "SLOTS_OFFERED", actorId: a.userId } } } });
  await audit(a.consultancyId, a.userId, "interview.offer_slots", "Interview", created.id, { profileId, slots: slots.length });
  const full = await loadInterview(a.consultancyId, created.id);
  if (opts.clientId) await notifyTeam(a.consultancyId, a.plan, p.requisition.clientId, "interview_slots_offered", { candidate: p.name, requisition: p.requisition.title, count: slots.length, href: `/app/requisitions/${p.requisition.id}` }, { ownerId: p.requisition.ownerId });
  else if (opts.send && full) await tell(a, full, "can be booked: please pick a time that suits you", "slots", { panel: false });
  return { ok: true, id: created.id };
}

/** Staff send (or re-send) the booking link to the candidate. */
export async function sendBookingLink(a: Actor, interviewId: string): Promise<Result> {
  const i = await loadInterview(a.consultancyId, interviewId);
  if (!i || i.status !== "AWAITING_SLOT") return { ok: false, error: "That interview is not waiting for a time." };
  if (!i.profile.email && !i.profile.phone) return { ok: false, error: "This candidate has no email or phone saved." };
  await tell(a, i, "can be booked: please pick a time that suits you", `slots-${Date.now()}`, { panel: false });
  await audit(a.consultancyId, a.userId, "interview.send_link", "Interview", interviewId);
  return { ok: true };
}

/** T10.2: the candidate picks a slot from the booking page. Authority is the signed link; no login. */
export async function bookSlot(token: string, slotId: string): Promise<Result<{ interviewId: string }>> {
  const id = verifyToken("booking", token);
  if (!id) return { ok: false, error: "This link is not valid." };
  const i = await db.interview.findUnique({ where: { id }, include: { profile: { select: profileSelect }, slots: true } });
  if (!i || i.status !== "AWAITING_SLOT") return { ok: false, error: "A time has already been chosen, or this interview was cancelled." };
  const slot = i.slots.find((s) => s.id === slotId);
  if (!slot || slot.takenAt) return { ok: false, error: "That time is no longer available. Please pick another." };
  if (slot.startsAt.getTime() < Date.now()) return { ok: false, error: "That time has passed. Please contact the consultant." };
  const done = await db.$transaction(async (tx) => {
    const claim = await tx.interviewSlot.updateMany({ where: { id: slot.id, takenAt: null }, data: { takenAt: new Date() } });
    if (claim.count !== 1) return false;
    const upd = await tx.interview.updateMany({ where: { id, status: "AWAITING_SLOT" }, data: { status: "SCHEDULED", scheduledAt: slot.startsAt } });
    if (upd.count !== 1) throw new Error("already booked");
    await tx.interviewEvent.create({ data: { interviewId: id, kind: "BOOKED", actorId: `link:${id}` } });
    return true;
  }).catch(() => false);
  if (!done) return { ok: false, error: "That time was just taken. Please pick another." };
  const full = await loadInterview(i.profile.requisition.consultancyId, id);
  const consultancy = await db.consultancy.findUnique({ where: { id: i.profile.requisition.consultancyId }, select: { plan: true } });
  if (full && consultancy) {
    const plan = consultancy.plan;
    await tell({ plan }, full, `is confirmed for ${when(full)}`, "booked");
    await notifyTeam(full.profile.requisition.consultancyId, plan, full.profile.requisition.clientId, "interview_booked", { candidate: full.profile.name, requisition: full.profile.requisition.title, at: when(full), href: `/app/requisitions/${full.profile.requisition.id}` }, { ownerId: full.profile.requisition.ownerId });
  }
  return { ok: true, interviewId: id };
}

// ---- Changing (T10.3, T10.8) ---------------------------------------------------------------------------------

export async function rescheduleInterview(a: Actor, interviewId: string, scheduledAt: Date, reason: string): Promise<Result> {
  const i = await loadInterview(a.consultancyId, interviewId);
  if (!i) return { ok: false, error: "That interview was not found." };
  if (i.status !== "SCHEDULED") return { ok: false, error: "Only a scheduled interview can be moved." };
  const upd = await db.interview.updateMany({ where: { id: interviewId, status: "SCHEDULED" }, data: { scheduledAt, rescheduleCount: { increment: 1 } } });
  if (upd.count !== 1) return { ok: false, error: "Someone else just changed this interview." };
  await db.interviewEvent.create({ data: { interviewId, kind: "RESCHEDULED", actorId: a.userId, reason } });
  await audit(a.consultancyId, a.userId, "interview.reschedule", "Interview", interviewId, { reason });
  const fresh = await loadInterview(a.consultancyId, interviewId);
  if (fresh) await tell(a, fresh, `has been moved to ${when(fresh)} (${reason})`, "moved");
  return { ok: true };
}

export async function cancelInterview(a: Actor, interviewId: string, reason: string): Promise<Result> {
  const i = await loadInterview(a.consultancyId, interviewId);
  if (!i) return { ok: false, error: "That interview was not found." };
  if (!isOpen(i.status)) return { ok: false, error: "This interview can no longer be cancelled." };
  const upd = await db.interview.updateMany({ where: { id: interviewId, status: i.status }, data: { status: "CANCELLED", cancelReason: reason, rescheduleCount: { increment: 1 } } });
  if (upd.count !== 1) return { ok: false, error: "Someone else just changed this interview." };
  await db.interviewEvent.create({ data: { interviewId, kind: "CANCELLED", actorId: a.userId, reason } });
  await audit(a.consultancyId, a.userId, "interview.cancel", "Interview", interviewId, { reason });
  const fresh = await loadInterview(a.consultancyId, interviewId);
  if (fresh) await tell(a, fresh, `has been cancelled (${reason})`, "cancelled");
  return { ok: true };
}

/** T10.8: nobody turned up. Only once the start time has passed. */
export async function markNoShow(a: Actor, interviewId: string, who: "candidate" | "panel", now = new Date()): Promise<Result> {
  const i = await loadInterview(a.consultancyId, interviewId);
  if (!i) return { ok: false, error: "That interview was not found." };
  if (i.status !== "SCHEDULED" || !i.scheduledAt) return { ok: false, error: "Only a scheduled interview can be marked as a no-show." };
  if (i.scheduledAt > now) return { ok: false, error: "The interview has not started yet." };
  const status: InterviewStatus = who === "candidate" ? "NO_SHOW_CANDIDATE" : "NO_SHOW_PANEL";
  const upd = await db.interview.updateMany({ where: { id: interviewId, status: "SCHEDULED" }, data: { status } });
  if (upd.count !== 1) return { ok: false, error: "Someone else just changed this interview." };
  await db.interviewEvent.create({ data: { interviewId, kind: "NO_SHOW", actorId: a.userId, reason: who } });
  await audit(a.consultancyId, a.userId, "interview.no_show", "Interview", interviewId, { who });
  return { ok: true };
}

// ---- Feedback (T10.6, T10.7) ---------------------------------------------------------------------------------

export async function submitFeedback(a: Actor, interviewId: string, f: Feedback, side: "CLIENT" | "STAFF", clientId?: string, now = new Date()): Promise<Result> {
  const i = await loadInterview(a.consultancyId, interviewId);
  if (!i || (clientId && i.profile.requisition.clientId !== clientId)) return { ok: false, error: "That interview was not found." };
  if ((i.status !== "SCHEDULED" && i.status !== "COMPLETED") || !i.scheduledAt) return { ok: false, error: "Feedback can be given once an interview has been held." };
  if (i.scheduledAt > now) return { ok: false, error: "The interview has not happened yet." };
  if ((await db.interviewFeedback.count({ where: { interviewId } })) >= 10) return { ok: false, error: "This interview already has the most feedback it can hold." };
  await db.$transaction([
    db.interviewFeedback.create({ data: { interviewId, rating: f.rating, strengths: f.strengths, concerns: f.concerns, recommendation: f.recommendation, authorId: a.userId, authorName: a.name.slice(0, 80), side } }),
    db.interview.updateMany({ where: { id: interviewId, status: "SCHEDULED" }, data: { status: "COMPLETED" } }),
    db.interviewEvent.create({ data: { interviewId, kind: "FEEDBACK", actorId: a.userId, reason: f.recommendation } }),
  ]);
  // The round's outcome moves the candidate: a rejection (with its reason) or a recommendation to make an offer.
  const to = stageAfterFeedback(f.recommendation);
  if (to && i.profile.stage === "INTERVIEW_SCHEDULED") {
    await moveProfile(i.profile.id, to, { actorId: a.userId, consultancyId: a.consultancyId, plan: a.plan, clientId: i.profile.requisition.clientId, reason: f.reason, comment: [`Round ${i.round} feedback`, f.concerns].filter(Boolean).join(": ").slice(0, 300) });
  }
  const summary = `Round ${i.round}: ${f.rating}/5${f.strengths ? `. Strengths: ${f.strengths}` : ""}${f.concerns ? `. Concerns: ${f.concerns}` : ""}`;
  await addProfileComment({ consultancyId: a.consultancyId, plan: a.plan, profileId: i.profile.id, side, internal: false, authorId: a.userId, authorName: a.name, body: summary.slice(0, 1000) }).catch(() => undefined);
  if (side === "CLIENT") await notifyTeam(a.consultancyId, a.plan, i.profile.requisition.clientId, "interview_feedback", { candidate: i.profile.name, requisition: i.profile.requisition.title, rating: f.rating, recommendation: f.recommendation, href: `/app/requisitions/${i.profile.requisition.id}` }, { ownerId: i.profile.requisition.ownerId });
  return { ok: true };
}

export type InterviewRow = Interview & { slots: Array<{ id: string; startsAt: Date; takenAt: Date | null }> };
