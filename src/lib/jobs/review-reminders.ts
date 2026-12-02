import { db } from "@/lib/db";
import { loadFeatureCheck } from "@/lib/features/bulk";
import { queueSafely } from "@/lib/notify";
import { chaseStep, daysWaiting, sentAfter, type ChaseStep } from "@/lib/requisition/review";
import { istDateKey } from "@/lib/time";

type Count = { queued: number; duplicate: number; skipped: number };
const tally = (c: Count, r: string): void => {
  if (r === "queued") c.queued++;
  else if (r === "duplicate") c.duplicate++;
  else c.skipped++;
};

/**
 * T9.4: chases a client who has not reviewed a submitted candidate. At N, 2N and 3N days (N is the client's own setting) the client
 * gets a reminder, a second reminder, and then the recruiter and the admins are told it is stuck. Each profile moves one step at a
 * time, so a run missed over a weekend never sends the backlog and a profile is never chased twice for the same step.
 */
export async function runReviewReminders(now = new Date()): Promise<Record<string, number>> {
  const [profiles, admins, isOn] = await Promise.all([
    db.profile.findMany({
      where: { stage: "SUBMITTED", requisition: { status: "OPEN", client: { active: true } } },
      select: { id: true, submittedAt: true, reminderCount: true, requisition: { select: { id: true, title: true, clientId: true, consultancyId: true, ownerId: true, client: { select: { name: true, reviewReminderDays: true, consultancy: { select: { name: true, plan: true } } } } } } },
    }),
    db.user.findMany({ where: { role: "ADMIN", active: true }, select: { id: true, email: true, consultancyId: true } }),
    loadFeatureCheck(),
  ]);

  const byReq = new Map<string, Array<{ id: string; step: ChaseStep; days: number; p: (typeof profiles)[number] }>>();
  for (const p of profiles) {
    const days = daysWaiting(p.submittedAt, now);
    const step = chaseStep(days, p.requisition.client.reviewReminderDays, p.reminderCount);
    if (step !== "none") byReq.set(p.requisition.id, [...(byReq.get(p.requisition.id) ?? []), { id: p.id, step, days, p }]);
  }

  const out = { requisitions: byReq.size, reminded: 0, escalated: 0, noContact: 0, featureOff: 0, queued: 0, duplicate: 0, skipped: 0 };
  const count: Count = { queued: 0, duplicate: 0, skipped: 0 };
  const day = istDateKey(now);

  for (const [reqId, due] of byReq) {
    const req = due[0]!.p.requisition;
    if (!isOn(req.consultancyId, req.clientId, "requisition_tracker")) {
      out.featureOff++;
      continue;
    }
    const plan = req.client.consultancy.plan;

    // 1) Reminders to the client for the profiles at step one or two.
    const remind = due.filter((d) => d.step === "first" || d.step === "second");
    if (remind.length) {
      const contact = await db.clientContact.findFirst({ where: { clientId: req.clientId, phone: { not: null } }, orderBy: { isPrimary: "desc" } });
      if (!contact?.phone) out.noContact++;
      else {
        const second = remind.some((d) => d.step === "second");
        const res = await queueSafely({
          consultancyId: req.consultancyId, plan, clientId: req.clientId, channel: "WHATSAPP", to: contact.phone, template: "profile_review_reminder",
          payload: { consultancy: req.client.consultancy.name, count: remind.length, requisition: req.title }, dedupeKey: `review:${reqId}:${second ? "2" : "1"}:${day}`,
        }, now);
        if (res !== "error") tally(count, res);
      }
      // The step is time-driven: it advances even when the client could not be reached, so the admin hears about it in the end.
      for (const d of remind) await db.profile.update({ where: { id: d.id }, data: { reminderCount: sentAfter(d.step), lastReminderAt: now } });
      out.reminded += remind.length;
    }

    // 2) Stuck: tell the recruiter and the admins once for the whole requisition.
    const stuck = due.filter((d) => d.step === "escalate");
    if (stuck.length) {
      const days = Math.max(...stuck.map((d) => d.days));
      const owner = req.ownerId ? await db.user.findFirst({ where: { id: req.ownerId, active: true }, select: { id: true, email: true } }) : null;
      const to = new Map<string, string>();
      if (owner) to.set(owner.id, owner.email);
      for (const a of admins.filter((x) => x.consultancyId === req.consultancyId)) to.set(a.id, a.email);
      const payload = { client: req.client.name, requisition: req.title, count: stuck.length, days, href: `/app/requisitions/${reqId}` };
      for (const [userId, email] of to) {
        const base = { consultancyId: req.consultancyId, plan, clientId: req.clientId, template: "review_escalation", payload };
        tally(count, (await queueSafely({ ...base, channel: "IN_APP", to: userId, dedupeKey: `esc:${reqId}:${day}:${userId}:app` }, now)) as string);
        tally(count, (await queueSafely({ ...base, channel: "EMAIL", to: email, dedupeKey: `esc:${reqId}:${day}:${userId}:email` }, now)) as string);
      }
      for (const d of stuck) await db.profile.update({ where: { id: d.id }, data: { reminderCount: sentAfter("escalate"), lastReminderAt: now } });
      out.escalated += stuck.length;
    }
  }
  return { ...out, ...count };
}
