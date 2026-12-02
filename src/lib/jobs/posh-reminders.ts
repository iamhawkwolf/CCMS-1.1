import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { loadFeatureCheck } from "@/lib/features/bulk";
import { queueSafely } from "@/lib/notify";
import { reportDue, reportReminder } from "@/lib/hr/policy";
import { istToday } from "@/lib/time";

/**
 * Tells the client's consultants and the admins when the POSH annual report is coming due or late: 30 days before, a week
 * before, on the day, and a week after. Only for clients that have a committee on record or ten or more people.
 */
export async function runPoshReminders(now = new Date()): Promise<Record<string, number>> {
  const today = istToday(now);
  const [clients, admins, assignments, isOn] = await Promise.all([
    db.client.findMany({
      where: { active: true },
      select: {
        id: true, name: true, consultancyId: true, consultancy: { select: { plan: true } },
        poshCommittee: { select: { formedOn: true } }, poshReports: { select: { year: true } },
        _count: { select: { employees: { where: { status: { in: ["ACTIVE", "ON_NOTICE", "ONBOARDING"] } } } } },
      },
    }),
    db.user.findMany({ where: { role: "ADMIN", active: true }, select: { id: true, consultancyId: true } }),
    db.clientAssignment.findMany({ where: { user: { active: true } }, select: { clientId: true, userId: true } }),
    loadFeatureCheck(),
  ]);
  const adminsOf = new Map<string, string[]>();
  for (const a of admins) adminsOf.set(a.consultancyId, [...(adminsOf.get(a.consultancyId) ?? []), a.id]);
  const staffOf = new Map<string, string[]>();
  for (const a of assignments) staffOf.set(a.clientId, [...(staffOf.get(a.clientId) ?? []), a.userId]);

  const out = { clients: 0, queued: 0, duplicate: 0, featureOff: 0 };
  for (const c of clients) {
    if (!c.poshCommittee && c._count.employees < 10) continue;
    out.clients++;
    const due = reportDue(today, c.poshReports.map((r) => r.year), c.poshCommittee?.formedOn ?? null);
    const r = due ? reportReminder(due.daysLeft) : null;
    if (!due || !r) continue;
    if (!isOn(c.consultancyId, c.id, "policies")) { out.featureOff++; continue; }
    const payload: Prisma.InputJsonValue = { title: `POSH annual report for ${due.year} ${r.title}`, body: `${c.name} · due ${due.dueOn.toISOString().slice(0, 10)}`, href: `/app/policies/posh?client=${c.id}` };
    for (const userId of new Set([...(adminsOf.get(c.consultancyId) ?? []), ...(staffOf.get(c.id) ?? [])])) {
      const res = await queueSafely({ consultancyId: c.consultancyId, plan: c.consultancy.plan, clientId: c.id, channel: "IN_APP", to: userId, template: "hr_reminder", payload, dedupeKey: `posh:${c.id}:${due.year}:${r.key}:${userId}` }, now);
      if (res === "queued") out.queued++;
      else if (res === "duplicate") out.duplicate++;
    }
  }
  return out;
}
