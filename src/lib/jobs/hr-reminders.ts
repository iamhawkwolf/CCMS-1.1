import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { loadFeatureCheck } from "@/lib/features/bulk";
import { queueSafely } from "@/lib/notify";
import { upcomingHrDates } from "@/lib/hr/dates";
import { reminderFor } from "@/lib/hr/reminders";
import { istToday } from "@/lib/time";

/** Tells the client's consultants (and the admins) about birthdays, work anniversaries and probation ends. In-app only. */
export async function runHrReminders(now = new Date()): Promise<Record<string, number>> {
  const today = istToday(now);
  const [employees, admins, assignments, isOn] = await Promise.all([
    db.employee.findMany({
      where: { status: { not: "EXITED" }, client: { active: true } },
      select: { id: true, name: true, status: true, dateOfBirth: true, joinedOn: true, probationEndsOn: true, clientId: true, client: { select: { name: true, consultancyId: true, consultancy: { select: { plan: true } } } } },
    }),
    db.user.findMany({ where: { role: "ADMIN", active: true }, select: { id: true, consultancyId: true } }),
    db.clientAssignment.findMany({ where: { user: { active: true } }, select: { clientId: true, userId: true } }),
    loadFeatureCheck(),
  ]);
  const adminsOf = new Map<string, string[]>();
  for (const a of admins) adminsOf.set(a.consultancyId, [...(adminsOf.get(a.consultancyId) ?? []), a.id]);
  const staffOf = new Map<string, string[]>();
  for (const a of assignments) staffOf.set(a.clientId, [...(staffOf.get(a.clientId) ?? []), a.userId]);

  const out = { employees: employees.length, queued: 0, duplicate: 0, featureOff: 0 };
  for (const e of employees) {
    const ev = upcomingHrDates([e], today, 7);
    if (ev.length === 0) continue;
    if (!isOn(e.client.consultancyId, e.clientId, "staff_profiles")) { out.featureOff++; continue; }
    const recipients = new Set([...(adminsOf.get(e.client.consultancyId) ?? []), ...(staffOf.get(e.clientId) ?? [])]);
    for (const event of ev) {
      const r = reminderFor(event, e.client.name);
      if (!r) continue;
      for (const userId of recipients) {
        const payload: Prisma.InputJsonValue = { title: r.title, body: r.body, href: `/app/employees/${e.id}` };
        const res = await queueSafely({ consultancyId: e.client.consultancyId, plan: e.client.consultancy.plan, clientId: e.clientId, channel: "IN_APP", to: userId, template: "hr_reminder", payload, dedupeKey: `${r.key}:${userId}` }, now);
        if (res === "queued") out.queued++;
        else if (res === "duplicate") out.duplicate++;
      }
    }
  }
  return out;
}
