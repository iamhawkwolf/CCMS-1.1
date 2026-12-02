import { db } from "@/lib/db";
import { loadFeatureCheck } from "@/lib/features/bulk";
import { queueSafely } from "@/lib/notify";
import { signToken } from "@/lib/auth/tokens";
import { fmtDay, lapseExpired } from "@/lib/services/offer";
import { expiryStep, joiningBucket } from "@/lib/offer/rules";
import { daysUntil, istToday } from "@/lib/time";

/**
 * T11.4 and T11.5, once an hour:
 *  - a sent offer whose last day has passed lapses by itself, and the recruiter is told;
 *  - in its last three days (two days before, the day before, and the last day) the candidate and the recruiter get a reminder;
 *  - before a joining date (about a week and the day before) the candidate and the recruiter get a reminder;
 *  - if the joining date has passed and nobody has recorded what happened, the recruiter is nudged once.
 * Dedupe keys hold the offer and the step, so a repeated run never repeats a message.
 */
export async function runOfferJobs(now = new Date()): Promise<Record<string, number>> {
  const out = { lapsed: await lapseExpired(now), expiring: 0, joining: 0, overdue: 0, featureOff: 0 };
  const today = istToday(now);
  const isOn = await loadFeatureCheck();
  const include = { profile: { select: { name: true, email: true, requisition: { select: { id: true, title: true, clientId: true, consultancyId: true, ownerId: true, consultancy: { select: { name: true, plan: true } } } } } } } as const;

  const sent = await db.offer.findMany({ where: { status: "SENT", validUntil: { gte: today } }, include });
  for (const o of sent) {
    if (expiryStep(o.status, o.validUntil, now) !== "remind") continue;
    const r = o.profile.requisition;
    if (!isOn(r.consultancyId, r.clientId, "requisition_tracker")) { out.featureOff++; continue; }
    const days = daysUntil(o.validUntil, now);
    const common = { consultancyId: r.consultancyId, plan: r.consultancy.plan, clientId: r.clientId };
    const when = days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`;
    if (o.profile.email) await queueSafely({ ...common, channel: "EMAIL", to: o.profile.email, template: "offer_expiring", payload: { role: o.designation, consultancy: r.consultancy.name, when, href: `/o/${signToken("offer", o.id)}` }, dedupeKey: `offer:${o.id}:expiring:${days}:e` }, now);
    if (r.ownerId) await queueSafely({ ...common, channel: "IN_APP", to: r.ownerId, template: "offer_update", payload: { candidate: o.profile.name, requisition: r.title, what: `has not answered yet; the offer closes ${when}`, href: `/app/requisitions/${r.id}` }, dedupeKey: `offer:${o.id}:expiring:${days}:a` }, now);
    out.expiring++;
  }

  const accepted = await db.offer.findMany({ where: { status: "ACCEPTED", joining: { in: ["PENDING", "CONFIRMED"] } }, include });
  for (const o of accepted) {
    const r = o.profile.requisition;
    if (!isOn(r.consultancyId, r.clientId, "requisition_tracker")) { out.featureOff++; continue; }
    const common = { consultancyId: r.consultancyId, plan: r.consultancy.plan, clientId: r.clientId };
    const bucket = joiningBucket(o.joiningDate, now);
    if (bucket) {
      const when = fmtDay(o.joiningDate);
      if (o.profile.email) await queueSafely({ ...common, channel: "EMAIL", to: o.profile.email, template: "joining_reminder", payload: { role: o.designation, consultancy: r.consultancy.name, when, href: `/o/${signToken("offer", o.id)}` }, dedupeKey: `offer:${o.id}:join:${bucket}:e` }, now);
      if (r.ownerId) await queueSafely({ ...common, channel: "IN_APP", to: r.ownerId, template: "offer_update", payload: { candidate: o.profile.name, requisition: r.title, what: `is due to join on ${when}${o.joining === "CONFIRMED" ? "" : ": confirm the date with them"}`, href: `/app/requisitions/${r.id}` }, dedupeKey: `offer:${o.id}:join:${bucket}:a` }, now);
      out.joining++;
    } else if (o.joiningDate < today && r.ownerId) {
      await queueSafely({ ...common, channel: "IN_APP", to: r.ownerId, template: "offer_update", payload: { candidate: o.profile.name, requisition: r.title, what: `was due to join on ${fmtDay(o.joiningDate)}: record whether they joined`, href: `/app/requisitions/${r.id}` }, dedupeKey: `offer:${o.id}:join:overdue` }, now);
      out.overdue++;
    }
  }
  return out;
}
