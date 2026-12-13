// T11: offers from first draft to joining and the replacement guarantee. Rules are in lib/offer/rules.ts.
//
// Who may do what: staff with `requisitions.manage` write, send, withdraw and track offers for clients they can see; the client's own
// users approve or ask for changes from the portal (they see the numbers, not the letter); the candidate, holding a signed link,
// accepts, declines or asks to talk. The status only moves along the paths in rules.ts, and each move is claimed with a
// "still in the status I read" condition so two clicks cannot both succeed.
import type { Offer, OfferStatus, Plan, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import type { Ctx } from "@/lib/auth/context";
import { signToken, verifyToken } from "@/lib/auth/tokens";
import { emailBaseUrl } from "@/lib/email/base-url";
import { queueSafely } from "@/lib/notify";
import { generateDocument } from "@/lib/docs/service";
import { fieldDef } from "@/lib/docs/fields";
import { moveProfile } from "@/lib/services/requisition";
import { notifyTeam } from "@/lib/services/team-notify";
import { recordEvent } from "@/lib/services/requisition-admin";
import { createPlacementInvoice } from "@/lib/services/placement";
import { istToday } from "@/lib/time";
import { canMoveOffer, guaranteeEnd, isEditable, isLive, withinGuarantee, type Component, type OfferDetails } from "@/lib/offer/rules";

export interface Actor { consultancyId: string; plan: Plan; userId: string; name: string }
type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

export const offerLink = (base: string, id: string): string => `${base}/o/${signToken("offer", id)}`;
const isoDate = (d: Date): string => d.toISOString().slice(0, 10);
const dateOf = (iso: string): Date => new Date(`${iso}T00:00:00Z`);
const inr = (n: number): string => `₹${n.toLocaleString("en-IN")}`;
export const fmtDay = (d: Date): string => d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });

const profileSelect = { id: true, name: true, stage: true, email: true, phone: true, requisition: { select: { id: true, title: true, clientId: true, consultancyId: true, ownerId: true, status: true, client: { select: { name: true } } } } } satisfies Prisma.ProfileSelect;

export async function loadOffer(consultancyId: string, id: string) {
  return db.offer.findFirst({ where: { id, consultancyId }, include: { profile: { select: profileSelect } } });
}
export type LoadedOffer = NonNullable<Awaited<ReturnType<typeof loadOffer>>>;

export const componentsOf = (o: Pick<Offer, "breakup">): Component[] => (Array.isArray(o.breakup) ? (o.breakup as unknown as Component[]).filter((c) => c && typeof c.name === "string" && typeof c.annual === "number") : []);

/** Claim a status change: only succeeds if the offer is still in `from`, and the path is allowed. */
async function move(id: string, from: OfferStatus, to: OfferStatus, data: Prisma.OfferUpdateManyMutationInput = {}): Promise<boolean> {
  if (!canMoveOffer(from, to)) return false;
  return (await db.offer.updateMany({ where: { id, status: from }, data: { ...data, status: to } })).count === 1;
}

const tell = async (o: LoadedOffer, plan: Plan, what: string): Promise<void> => {
  const r = o.profile.requisition;
  await notifyTeam(r.consultancyId, plan, r.clientId, "offer_update", { candidate: o.profile.name, requisition: r.title, what, href: `/app/requisitions/${r.id}` }, { ownerId: r.ownerId });
};

// ---- Writing the offer (T11.1) ---------------------------------------------------------------------------------

export async function createOffer(a: Actor, profileId: string, d: OfferDetails): Promise<Result<{ id: string }>> {
  const p = await db.profile.findFirst({ where: { id: profileId, requisition: { consultancyId: a.consultancyId } }, select: profileSelect });
  if (!p) return { ok: false, error: "That candidate was not found." };
  if (p.requisition.status !== "OPEN" && p.requisition.status !== "ON_HOLD") return { ok: false, error: "The requisition is closed." };
  if (p.stage !== "INTERVIEW_SCHEDULED" && p.stage !== "OFFERED") return { ok: false, error: "An offer can be made once a candidate has been interviewed." };
  const existing = await db.offer.findMany({ where: { profileId }, select: { status: true } });
  if (existing.some((o) => isLive(o.status))) return { ok: false, error: "This candidate already has an offer in progress. Withdraw it first to make another." };
  if (p.stage === "INTERVIEW_SCHEDULED") {
    const m = await moveProfile(p.id, "OFFERED", { actorId: a.userId, consultancyId: a.consultancyId, plan: a.plan, clientId: p.requisition.clientId, comment: "Offer prepared" });
    if (!m.ok) return { ok: false, error: m.error ?? "Could not move the candidate to the offer stage." };
  }
  const o = await db.offer.create({ data: { consultancyId: a.consultancyId, profileId, designation: d.designation, department: d.department, location: d.location, reportingTo: d.reportingTo, probationMonths: d.probationMonths, noticeDays: d.noticeDays, candidateAddress: d.candidateAddress, ctc: d.ctc, breakup: d.breakup as unknown as Prisma.InputJsonValue, joiningDate: dateOf(d.joiningDate), validUntil: dateOf(d.validUntil), guaranteeDays: d.guaranteeDays, createdById: a.userId } });
  await audit(a.consultancyId, a.userId, "offer.create", "Offer", o.id, { profileId, ctc: d.ctc });
  return { ok: true, id: o.id };
}

/** Editing changes the numbers, so any letter already made is out of date and has to be made again. */
export async function updateOffer(a: Actor, offerId: string, d: OfferDetails): Promise<Result> {
  const o = await loadOffer(a.consultancyId, offerId);
  if (!o) return { ok: false, error: "That offer was not found." };
  if (!isEditable(o.status)) return { ok: false, error: "This offer can no longer be edited. Withdraw it and start a new one." };
  const upd = await db.offer.updateMany({ where: { id: offerId, status: o.status }, data: { designation: d.designation, department: d.department, location: d.location, reportingTo: d.reportingTo, probationMonths: d.probationMonths, noticeDays: d.noticeDays, candidateAddress: d.candidateAddress, ctc: d.ctc, breakup: d.breakup as unknown as Prisma.InputJsonValue, joiningDate: dateOf(d.joiningDate), validUntil: dateOf(d.validUntil), guaranteeDays: d.guaranteeDays, docId: null, status: o.status === "LAPSED" ? "DRAFT" : o.status } });
  if (upd.count !== 1) return { ok: false, error: "Someone else just changed this offer." };
  await audit(a.consultancyId, a.userId, "offer.update", "Offer", offerId);
  return { ok: true };
}

/** T11.2: the letter, made from one of the consultancy's offer-letter templates with this offer's values. */
export async function generateLetter(ctx: Ctx, offerId: string, templateId: string): Promise<Result> {
  const o = await loadOffer(ctx.consultancyId, offerId);
  if (!o) return { ok: false, error: "That offer was not found." };
  if (!isEditable(o.status)) return { ok: false, error: "The letter can only be made before the client approves." };
  const tpl = await db.docTemplate.findFirst({ where: { id: templateId, consultancyId: ctx.consultancyId, kind: "OFFER", archivedAt: null }, select: { id: true } });
  if (!tpl) return { ok: false, error: "Choose one of your offer-letter templates." };
  const values: Record<string, string> = {
    "candidate.name": o.profile.name, "candidate.address": o.candidateAddress ?? "", "candidate.email": o.profile.email ?? "", "candidate.phone": o.profile.phone ?? "",
    "offer.designation": o.designation, "offer.department": o.department ?? "", "offer.location": o.location ?? "", "offer.ctc": String(o.ctc), "offer.joiningDate": isoDate(o.joiningDate), "offer.validTill": isoDate(o.validUntil),
    "offer.reportingTo": o.reportingTo ?? "", "offer.probationMonths": o.probationMonths === null ? "" : String(o.probationMonths), "offer.noticeDays": o.noticeDays === null ? "" : String(o.noticeDays),
  };
  const res = await generateDocument(db, ctx, { clientId: o.profile.requisition.clientId, templateId, values });
  if (!res.ok) {
    const missing = Object.keys(res.errors).map((k) => fieldDef(k).label).join(", ");
    return { ok: false, error: res.error ?? `The letter needs more details: ${missing}. Fill ${Object.keys(res.errors).length === 1 ? "it" : "them"} in under "Edit the offer", then make the letter again.` };
  }
  await db.offer.update({ where: { id: offerId }, data: { docId: res.id } });
  await audit(ctx.consultancyId, ctx.userId, "offer.letter", "Offer", offerId, { docId: res.id });
  return { ok: true };
}

// ---- The client approves first (T11.2) ------------------------------------------------------------------------

export async function submitForApproval(a: Actor, offerId: string): Promise<Result> {
  const o = await loadOffer(a.consultancyId, offerId);
  if (!o) return { ok: false, error: "That offer was not found." };
  if (!o.docId) return { ok: false, error: "Make the offer letter first." };
  if (o.validUntil < istToday(new Date())) return { ok: false, error: "The last day to accept has passed. Edit the offer and set a new date." };
  if (!(await move(offerId, o.status, "PENDING_APPROVAL", { approvalNote: null }))) return { ok: false, error: "This offer cannot be sent for approval from its current status." };
  await audit(a.consultancyId, a.userId, "offer.submit", "Offer", offerId);
  // The client sees it under Approvals too. An earlier request for the same offer (sent back for changes, then sent again) is closed first.
  await db.approval.updateMany({ where: { consultancyId: a.consultancyId, linkedType: "OFFER", linkedId: offerId, status: "PENDING" }, data: { status: "CANCELLED" } });
  await db.approval.create({ data: { consultancyId: a.consultancyId, clientId: o.profile.requisition.clientId, kind: "OFFER", title: `Offer letter for ${o.profile.name}, ${o.designation}`, details: "Please read the offer letter and approve it, or say what to change. Once you approve we send it to the candidate.", linkedType: "OFFER", linkedId: offerId, requestedById: a.userId } });
  // The client's own portal users hear by email; the portal shows the offer waiting.
  const users = await db.user.findMany({ where: { clientId: o.profile.requisition.clientId, role: "CLIENT_USER", active: true }, select: { email: true } });
  const base = await emailBaseUrl();
  for (const u of users) await queueSafely({ consultancyId: a.consultancyId, plan: a.plan, clientId: o.profile.requisition.clientId, channel: "EMAIL", to: u.email, template: "offer_approval", payload: { role: o.designation, requisition: o.profile.requisition.title, href: `/portal/requisitions/${o.profile.requisition.id}?profile=${o.profile.id}`, base }, dedupeKey: `offer:${offerId}:approval:${u.email.toLowerCase()}:${o.updatedAt.getTime()}` });
  return { ok: true };
}

/** The client already chose the candidate, so the offer letter goes straight to the candidate. The skipped approval is recorded with who did it. */
export async function sendWithoutApproval(a: Actor, offerId: string): Promise<Result> {
  const o = await loadOffer(a.consultancyId, offerId);
  if (!o) return { ok: false, error: "That offer was not found." };
  if (o.status !== "DRAFT" && o.status !== "CHANGES_REQUESTED") return { ok: false, error: "This offer is already past the draft stage." };
  if (!o.docId) return { ok: false, error: "Make the offer letter first." };
  if (!(await move(offerId, o.status, "APPROVED", { approvedAt: new Date(), approvedById: a.userId, approvalNote: `Client approval skipped: sent straight to the candidate by ${a.name}` }))) return { ok: false, error: "Someone else just changed this offer." };
  await audit(a.consultancyId, a.userId, "offer.skip_approval", "Offer", offerId);
  await db.approval.updateMany({ where: { consultancyId: a.consultancyId, linkedType: "OFFER", linkedId: offerId, status: "PENDING" }, data: { status: "CANCELLED" } });
  const sent = await sendToCandidate(a, offerId);
  // If it could not be sent (no contact saved, date passed), it waits as Approved and "Send the offer to the candidate" tries again.
  return sent;
}

/** A client user approves, or asks for changes. Only this client's offers, and only while it waits on them. */
export async function clientDecision(a: Actor, clientId: string, offerId: string, decision: "approve" | "changes", note: string | null): Promise<Result> {
  const o = await db.offer.findFirst({ where: { id: offerId, consultancyId: a.consultancyId, profile: { requisition: { clientId } } }, include: { profile: { select: profileSelect } } });
  if (!o) return { ok: false, error: "That offer was not found." };
  const cleaned = note?.trim().slice(0, 500) || null;
  if (decision === "changes" && (cleaned ?? "").length < 3) return { ok: false, error: "Say what you would like changed." };
  const ok = decision === "approve" ? await move(offerId, o.status, "APPROVED", { approvedAt: new Date(), approvedById: a.userId, approvalNote: cleaned }) : await move(offerId, o.status, "CHANGES_REQUESTED", { approvalNote: cleaned });
  if (!ok) return { ok: false, error: "This offer is not waiting for your approval." };
  await audit(a.consultancyId, a.userId, `offer.client_${decision}`, "Offer", offerId);
  await db.approval.updateMany({ where: { consultancyId: a.consultancyId, linkedType: "OFFER", linkedId: offerId, status: "PENDING" }, data: { status: decision === "approve" ? "APPROVED" : "CHANGES_REQUESTED", decidedById: a.userId, decidedAt: new Date(), decisionComment: cleaned } });
  await tell(o, a.plan, decision === "approve" ? "was approved by the client" : `needs changes: ${cleaned}`);
  return { ok: true };
}

// ---- Sending to the candidate (T11.3) ------------------------------------------------------------------------

export async function sendToCandidate(a: Actor, offerId: string): Promise<Result> {
  const o = await loadOffer(a.consultancyId, offerId);
  if (!o) return { ok: false, error: "That offer was not found." };
  if (o.status !== "APPROVED") return { ok: false, error: "The client has to approve the offer first." };
  if (o.validUntil < istToday(new Date())) return { ok: false, error: "The last day to accept has passed. Edit the offer and set a new date." };
  if (!o.profile.email && !o.profile.phone) return { ok: false, error: "This candidate has no email or phone saved to send it to." };
  const base = await emailBaseUrl();
  if (!base) return { ok: false, error: "APP_URL is not set, so no link can be sent." };
  if (!(await move(offerId, "APPROVED", "SENT", { sentAt: new Date() }))) return { ok: false, error: "Someone else just changed this offer." };
  await audit(a.consultancyId, a.userId, "offer.send", "Offer", offerId);
  const consultancy = await db.consultancy.findUniqueOrThrow({ where: { id: a.consultancyId }, select: { name: true } });
  const href = `/o/${signToken("offer", offerId)}`;
  const common = { consultancyId: a.consultancyId, plan: a.plan, clientId: o.profile.requisition.clientId };
  if (o.profile.email) await queueSafely({ ...common, channel: "EMAIL", to: o.profile.email, template: "offer_sent", payload: { role: o.designation, consultancy: consultancy.name, until: fmtDay(o.validUntil), href }, dedupeKey: `offer:${offerId}:sent:e` });
  if (o.profile.phone) await queueSafely({ ...common, channel: "WHATSAPP", to: o.profile.phone, template: "offer_sent", payload: { consultancy: consultancy.name, role: o.designation, until: fmtDay(o.validUntil), link: `${base}${href}` }, dedupeKey: `offer:${offerId}:sent:w` });
  return { ok: true };
}

/** The candidate's answer, from the signed link. Accept, decline (with a reason) or ask to talk (a note; the offer stays open). */
export async function candidateAnswer(token: string, action: "accept" | "decline" | "counter", note: string | null, now = new Date()): Promise<Result<{ status: OfferStatus }>> {
  const id = verifyToken("offer", token);
  if (!id) return { ok: false, error: "This link is not valid." };
  const o = await db.offer.findUnique({ where: { id }, include: { profile: { select: profileSelect } } });
  if (!o || o.status !== "SENT") return { ok: false, error: "This offer is not open for an answer any more." };
  if (o.validUntil < istToday(now)) return { ok: false, error: "The last day to answer has passed. Please contact the consultant." };
  const consultancy = await db.consultancy.findUnique({ where: { id: o.consultancyId }, select: { plan: true } });
  if (!consultancy) return { ok: false, error: "This offer is not available." };
  const text = (note ?? "").trim().slice(0, 500);
  if (action === "accept") {
    if (!(await move(id, "SENT", "ACCEPTED", { respondedAt: now, counterNote: text || o.counterNote }))) return { ok: false, error: "This offer was just changed. Please reload." };
    await tell(o as LoadedOffer, consultancy.plan, "was accepted by the candidate");
    return { ok: true, status: "ACCEPTED" };
  }
  if (action === "decline") {
    if (text.length < 3) return { ok: false, error: "Say why you are declining, so we can pass it on." };
    if (!(await move(id, "SENT", "DECLINED", { respondedAt: now, declineReason: text }))) return { ok: false, error: "This offer was just changed. Please reload." };
    await moveProfile(o.profile.id, "REJECTED", { actorId: `link:offer:${id}`, consultancyId: o.consultancyId, plan: consultancy.plan, clientId: o.profile.requisition.clientId, reason: "OTHER", comment: `Declined the offer: ${text}`.slice(0, 300) });
    await tell(o as LoadedOffer, consultancy.plan, `was declined: ${text}`);
    return { ok: true, status: "DECLINED" };
  }
  if (text.length < 3) return { ok: false, error: "Say what you would like to change." };
  await db.offer.updateMany({ where: { id, status: "SENT" }, data: { counterNote: text } });
  await tell(o as LoadedOffer, consultancy.plan, `has a note from the candidate: ${text}`);
  return { ok: true, status: "SENT" };
}

/** The candidate said yes some other way (phone, WhatsApp, email), so staff record it. Only a sent offer that is still open can be accepted. */
export async function recordAcceptance(a: Actor, offerId: string, how: string, now = new Date()): Promise<Result> {
  const o = await loadOffer(a.consultancyId, offerId);
  if (!o) return { ok: false, error: "That offer was not found." };
  if (o.status !== "SENT") return { ok: false, error: "Only an offer that has been sent to the candidate can be marked as accepted." };
  if (o.validUntil < istToday(now)) return { ok: false, error: "The last day to accept has passed. Edit the offer and set a new date first." };
  const via = how.trim().slice(0, 40) || "other";
  if (!(await move(offerId, "SENT", "ACCEPTED", { respondedAt: now, counterNote: `Accepted (recorded by ${a.name}, via ${via})` }))) return { ok: false, error: "Someone else just changed this offer." };
  await audit(a.consultancyId, a.userId, "offer.accept_recorded", "Offer", offerId, { via });
  return { ok: true };
}

export async function withdrawOffer(a: Actor, offerId: string): Promise<Result> {
  const o = await loadOffer(a.consultancyId, offerId);
  if (!o) return { ok: false, error: "That offer was not found." };
  if (o.joining === "JOINED") return { ok: false, error: "This candidate has joined." };
  if (!(await move(offerId, o.status, "WITHDRAWN"))) return { ok: false, error: "This offer cannot be withdrawn from its current status." };
  await audit(a.consultancyId, a.userId, "offer.withdraw", "Offer", offerId);
  await db.approval.updateMany({ where: { consultancyId: a.consultancyId, linkedType: "OFFER", linkedId: offerId, status: "PENDING" }, data: { status: "CANCELLED" } });
  return { ok: true };
}

// ---- Joining (T11.5, T11.7) and the guarantee (T11.6) -----------------------------------------------------------

export async function confirmJoining(a: Actor, offerId: string, now = new Date()): Promise<Result> {
  const o = await loadOffer(a.consultancyId, offerId);
  if (!o || o.status !== "ACCEPTED") return { ok: false, error: "Only an accepted offer can be confirmed." };
  const upd = await db.offer.updateMany({ where: { id: offerId, status: "ACCEPTED", joining: "PENDING" }, data: { joining: "CONFIRMED", confirmedOn: istToday(now) } });
  if (upd.count !== 1) return { ok: false, error: "The joining was already confirmed or has been recorded." };
  await audit(a.consultancyId, a.userId, "offer.confirm_joining", "Offer", offerId);
  return { ok: true };
}

/** Marks the candidate joined: the profile reaches Joined, which counts toward the openings and closes the requisition when full. */
export async function markJoined(a: Actor, offerId: string, joinedOn: Date, now = new Date()): Promise<Result<{ invoiceNote: string }>> {
  const o = await loadOffer(a.consultancyId, offerId);
  if (!o || o.status !== "ACCEPTED") return { ok: false, error: "Only an accepted offer can be marked as joined." };
  if (o.joining === "JOINED" || o.joining === "DID_NOT_JOIN") return { ok: false, error: "The joining has already been recorded." };
  if (joinedOn > istToday(now)) return { ok: false, error: "The joining date is in the future." };
  const claim = await db.offer.updateMany({ where: { id: offerId, status: "ACCEPTED", joining: { in: ["PENDING", "CONFIRMED"] } }, data: { joining: "JOINED", joinedOn, guaranteeEndsOn: guaranteeEnd(joinedOn, o.guaranteeDays) } });
  if (claim.count !== 1) return { ok: false, error: "Someone else just recorded this." };
  const m = await moveProfile(o.profile.id, "JOINED", { actorId: a.userId, consultancyId: a.consultancyId, plan: a.plan, clientId: o.profile.requisition.clientId, comment: `Joined on ${fmtDay(joinedOn)}` });
  if (!m.ok && o.profile.stage !== "JOINED") {
    await db.offer.updateMany({ where: { id: offerId }, data: { joining: o.joining, joinedOn: null, guaranteeEndsOn: null } });
    return { ok: false, error: m.error ?? "Could not mark the candidate as joined." };
  }
  await audit(a.consultancyId, a.userId, "offer.joined", "Offer", offerId, { joinedOn: isoDate(joinedOn) });
  // T12.2: the fee invoice, as a draft to review. A problem here (no fee terms yet) never undoes the joining; it is reported instead.
  let invoiceNote = "";
  try {
    const inv = await createPlacementInvoice({ consultancyId: a.consultancyId, plan: a.plan, userId: a.userId }, offerId, now);
    invoiceNote = inv.ok ? `A draft invoice ${inv.number} for ${inr(inv.feePaise / 100)} (before GST) was created: review and send it under Invoices.` : `No invoice was made: ${inv.error}`;
  } catch (e) {
    console.error("[placement] could not create the fee invoice:", e instanceof Error ? e.message : e);
    invoiceNote = "The invoice could not be made just now. Create it from the placement.";
  }
  return { ok: true, invoiceNote };
}

export async function markDidNotJoin(a: Actor, offerId: string, reason: string): Promise<Result> {
  const o = await loadOffer(a.consultancyId, offerId);
  if (!o || o.status !== "ACCEPTED") return { ok: false, error: "Only an accepted offer can be marked this way." };
  const claim = await db.offer.updateMany({ where: { id: offerId, status: "ACCEPTED", joining: { in: ["PENDING", "CONFIRMED"] } }, data: { joining: "DID_NOT_JOIN", didNotJoinReason: reason } });
  if (claim.count !== 1) return { ok: false, error: "The joining has already been recorded." };
  await moveProfile(o.profile.id, "REJECTED", { actorId: a.userId, consultancyId: a.consultancyId, plan: a.plan, clientId: o.profile.requisition.clientId, reason: "OTHER", comment: `Accepted but did not join: ${reason}`.slice(0, 300) });
  await audit(a.consultancyId, a.userId, "offer.did_not_join", "Offer", offerId, { reason });
  return { ok: true };
}

/** T11.6: someone left. Inside the guarantee a replacement requisition is opened from the original; outside it, only the exit is recorded. */
export async function recordEarlyExit(a: Actor, offerId: string, exitOn: Date, reason: string): Promise<Result<{ replacementId: string | null }>> {
  const o = await loadOffer(a.consultancyId, offerId);
  if (!o || o.joining !== "JOINED" || !o.joinedOn) return { ok: false, error: "Only a candidate who has joined can be recorded as having left." };
  if (o.earlyExitOn) return { ok: false, error: "Their leaving has already been recorded." };
  if (exitOn < o.joinedOn) return { ok: false, error: "They cannot leave before they joined." };
  const inside = withinGuarantee(exitOn, o.guaranteeEndsOn);
  const orig = await db.requisition.findUnique({ where: { id: o.profile.requisition.id } });
  if (!orig) return { ok: false, error: "The requisition was not found." };
  const claim = await db.offer.updateMany({ where: { id: offerId, earlyExitOn: null }, data: { earlyExitOn: exitOn, earlyExitReason: reason } });
  if (claim.count !== 1) return { ok: false, error: "Someone else just recorded this." };
  let replacementId: string | null = null;
  if (inside) {
    replacementId = await db.$transaction(async (tx) => {
      const r = await tx.requisition.create({
        data: { consultancyId: orig.consultancyId, clientId: orig.clientId, createdById: a.userId, ownerId: orig.ownerId, duplicatedFromId: orig.id, title: orig.title, department: orig.department, openings: 1, source: "CONSULTANT", location: orig.location, experienceMin: orig.experienceMin, experienceMax: orig.experienceMax, skills: orig.skills, budgetMin: orig.budgetMin, budgetMax: orig.budgetMax, noticeMaxDays: orig.noticeMaxDays, priority: "HIGH", notes: `Free replacement for ${o.profile.name}, who left on ${fmtDay(exitOn)} within the ${o.guaranteeDays}-day guarantee: ${reason}`.slice(0, 2000) },
      });
      await recordEvent(tx, r.id, "CREATED", a.userId, { data: { source: "CONSULTANT", duplicatedFrom: orig.title, duplicatedFromId: orig.id } });
      await recordEvent(tx, orig.id, "DUPLICATED", a.userId, { data: { newId: r.id, newTitle: r.title } });
      await tx.offer.update({ where: { id: offerId }, data: { replacementRequisitionId: r.id } });
      return r.id;
    });
  }
  await audit(a.consultancyId, a.userId, "offer.early_exit", "Offer", offerId, { exitOn: isoDate(exitOn), inside, replacementId });
  return { ok: true, replacementId };
}

// ---- What the jobs do ------------------------------------------------------------------------------------------

/** Offers whose last day has passed lapse by themselves. Returns the offers that lapsed so the caller can tell staff. */
export async function lapseExpired(now = new Date()): Promise<number> {
  const rows = await db.offer.findMany({ where: { status: "SENT", validUntil: { lt: istToday(now) } }, include: { profile: { select: profileSelect } } });
  let n = 0;
  for (const o of rows) {
    if (!(await move(o.id, "SENT", "LAPSED"))) continue;
    n++;
    const plan = (await db.consultancy.findUnique({ where: { id: o.consultancyId }, select: { plan: true } }))?.plan;
    if (plan) await tell(o, plan, "lapsed: the candidate did not answer in time");
  }
  return n;
}
