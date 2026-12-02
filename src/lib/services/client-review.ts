// T9: a client's decision on candidates, from the portal (one or several at once) or from a shared link. One function, so the
// checks, the history entry and the notification to the consultant are the same whichever way the client came in.
import type { Plan } from "@prisma/client";
import { db } from "@/lib/db";
import { queueSafely } from "@/lib/notify";
import { isFeatureOn } from "@/lib/features/server";
import { moveProfile } from "@/lib/services/requisition";
import { notifyTeam } from "@/lib/services/team-notify";
import { reasonLabel, type CheckedReview } from "@/lib/requisition/review";
import type { Stage } from "@/lib/requisition/stages";

const VERB: Record<CheckedReview["to"], string> = { SHORTLISTED: "shortlisted", REJECTED: "rejected", INTERVIEW_SCHEDULED: "asked to interview" };

export interface ClientReviewInput {
  consultancyId: string;
  plan: Plan;
  clientId: string;
  /** When given, every profile must be on this requisition. */
  requisitionId?: string;
  profileIds: string[];
  review: CheckedReview;
  /** The client user, or "link:<pack id>" for someone acting from a shared link. */
  actorId: string | null;
  /** A name the person typed (shared link only); it goes in the comment, since it is not verified. */
  signedAs?: string | null;
}

export type ClientReviewResult = { ok: true; done: number; failed: string[] } | { ok: false; error: string };

export async function reviewAsClient(i: ClientReviewInput): Promise<ClientReviewResult> {
  const ids = [...new Set(i.profileIds)].slice(0, 50);
  if (ids.length === 0) return { ok: false, error: "Choose at least one candidate." };
  // Every profile must be this client's, in this consultancy (and on this requisition when one is named). Anything else is silently not found.
  const profiles = await db.profile.findMany({ where: { id: { in: ids }, requisition: { consultancyId: i.consultancyId, clientId: i.clientId, ...(i.requisitionId ? { id: i.requisitionId } : {}) } }, select: { id: true, name: true, requisition: { select: { id: true, title: true, ownerId: true, client: { select: { name: true } }, consultancy: { select: { name: true } } } } } });
  if (profiles.length === 0) return { ok: false, error: "Those candidates were not found." };

  const comment = [i.signedAs ? `(${i.signedAs.trim().slice(0, 60)})` : null, i.review.comment].filter(Boolean).join(" ") || null;
  let done = 0;
  const failed: string[] = [];
  for (const p of profiles) {
    const res = await moveProfile(p.id, i.review.to as Stage, { comment, reason: i.review.reason, actorId: i.actorId, consultancyId: i.consultancyId, plan: i.plan, clientId: i.clientId });
    if (res.ok) done++;
    else failed.push(`${p.name}: ${res.error ?? "could not be changed"}`);
  }
  if (done === 0) return { ok: false, error: failed[0] ?? "Nothing was changed." };

  // Tell the recruiter at once (inbox, and WhatsApp if they have a number and WhatsApp is on for this client).
  const first = profiles[0]!;
  const req = first.requisition;
  const single = profiles.length === 1;
  const payload = { requisition: req.title, stage: i.review.to, comment, reason: reasonLabel(i.review.reason), candidate: single ? first.name : null, count: done, href: `/app/requisitions/${req.id}` };
  await notifyTeam(i.consultancyId, i.plan, i.clientId, "client_reviewed_profile", payload, { ownerId: req.ownerId });
  const targets = req.ownerId ? await db.user.findMany({ where: { id: req.ownerId, active: true, phone: { not: null } }, select: { phone: true } }) : [];
  if (targets.length && (await isFeatureOn("whatsapp_reminders", i.consultancyId, i.plan, i.clientId))) {
    for (const t of targets) await queueSafely({ consultancyId: i.consultancyId, plan: i.plan, clientId: i.clientId, channel: "WHATSAPP", to: t.phone!, template: "client_action", payload: { consultancy: req.consultancy.name, client: req.client.name, action: VERB[i.review.to], count: done, requisition: req.title } });
  }
  return { ok: true, done, failed };
}

/** A comment on one candidate, from either side (T9.8). Internal notes are for staff only and are refused from a client. */
export async function addProfileComment(i: { consultancyId: string; plan: Plan; profileId: string; requisitionId?: string; clientId?: string; side: "CLIENT" | "STAFF"; internal: boolean; authorId: string; authorName: string; body: string }): Promise<{ ok: true } | { ok: false; error: string }> {
  if (i.side === "CLIENT" && i.internal) return { ok: false, error: "Not allowed." };
  const p = await db.profile.findFirst({
    where: { id: i.profileId, requisition: { consultancyId: i.consultancyId, ...(i.clientId ? { clientId: i.clientId } : {}), ...(i.requisitionId ? { id: i.requisitionId } : {}) } },
    select: { id: true, name: true, requisition: { select: { id: true, title: true, clientId: true, ownerId: true } } },
  });
  if (!p) return { ok: false, error: "That candidate was not found." };
  await db.profileComment.create({ data: { profileId: p.id, authorId: i.authorId, authorName: i.authorName.slice(0, 80), side: i.side, internal: i.internal, body: i.body } });
  if (i.side === "CLIENT") await notifyTeam(i.consultancyId, i.plan, p.requisition.clientId, "client_commented", { requisition: p.requisition.title, candidate: p.name, comment: i.body.slice(0, 200), href: `/app/requisitions/${p.requisition.id}` }, { ownerId: p.requisition.ownerId });
  return { ok: true };
}
