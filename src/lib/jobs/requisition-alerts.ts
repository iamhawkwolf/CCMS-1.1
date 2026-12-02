import { db } from "@/lib/db";
import { loadFeatureCheck } from "@/lib/features/bulk";
import { queueSafely } from "@/lib/notify";
import { requisitionAlerts, type RequisitionAlert } from "@/lib/requisition/alerts";
import { addDays, formatDate, istToday } from "@/lib/time";
import { whenLabel } from "./rules";

const wording = (a: RequisitionAlert, deadline: Date | null): { what: string; detail: string } =>
  a.kind === "deadline" ? { what: `deadline ${whenLabel(a.days)}`, detail: deadline ? `due ${formatDate(deadline)}` : "" } : { what: `open for ${a.days} days`, detail: "still not filled" };

/**
 * T5.7. Tells the recruiter when an open requisition is near or past its deadline, or has been open a long time.
 * With no recruiter it goes to the admins; overdue and long-aged ones also go to the admins. Inbox plus email, never WhatsApp
 * (a WhatsApp message needs a pre-approved template). The dedupe key includes the alert bucket, so each is sent once.
 */
export async function runRequisitionAlerts(now = new Date()): Promise<Record<string, number>> {
  // Anything that could possibly alert: a deadline within a week or already past, or open 30+ days. The rules decide the rest.
  const [reqs, admins, isOn] = await Promise.all([
    db.requisition.findMany({
      where: { status: "OPEN", client: { active: true }, OR: [{ deadline: { lte: addDays(istToday(now), 7) } }, { createdAt: { lte: addDays(now, -30) } }] },
      select: { id: true, title: true, clientId: true, consultancyId: true, deadline: true, createdAt: true, status: true, client: { select: { name: true } }, owner: { select: { id: true, email: true, active: true } }, consultancy: { select: { plan: true } } },
    }),
    db.user.findMany({ where: { role: "ADMIN", active: true }, select: { id: true, email: true, consultancyId: true } }),
    loadFeatureCheck(),
  ]);

  const adminsOf = new Map<string, typeof admins>();
  for (const a of admins) adminsOf.set(a.consultancyId, [...(adminsOf.get(a.consultancyId) ?? []), a]);

  const out = { requisitions: reqs.length, alerts: 0, queued: 0, duplicate: 0, skipped: 0, featureOff: 0 };
  for (const r of reqs) {
    const alerts = requisitionAlerts(r, now);
    if (alerts.length === 0) continue;
    if (!isOn(r.consultancyId, r.clientId, "requisition_tracker")) {
      out.featureOff++;
      continue;
    }
    for (const a of alerts) {
      out.alerts++;
      const recipients = new Map<string, { id: string; email: string }>();
      if (r.owner?.active) recipients.set(r.owner.id, { id: r.owner.id, email: r.owner.email });
      if (!r.owner?.active || a.escalate) for (const adm of adminsOf.get(r.consultancyId) ?? []) recipients.set(adm.id, { id: adm.id, email: adm.email });

      const { what, detail } = wording(a, r.deadline);
      const payload = { title: r.title, client: r.client.name, what, detail, href: `/app/requisitions/${r.id}` };
      const base = { consultancyId: r.consultancyId, plan: r.consultancy.plan, clientId: r.clientId, template: "requisition_alert", payload };
      for (const u of recipients.values()) {
        const key = `ra:${r.id}:${a.bucket}:${u.id}`;
        const results = [
          await queueSafely({ ...base, channel: "IN_APP", to: u.id, dedupeKey: `${key}:app` }, now),
          await queueSafely({ ...base, channel: "EMAIL", to: u.email, dedupeKey: `${key}:email` }, now),
        ];
        for (const res of results) {
          if (res === "queued") out.queued++;
          else if (res === "duplicate") out.duplicate++;
          else out.skipped++;
        }
      }
    }
  }
  return out;
}
