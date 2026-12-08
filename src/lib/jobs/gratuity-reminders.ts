import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { gratuityDate, gratuityMilestone } from "@/lib/compliance/registrations";
import { loadFeatureCheck } from "@/lib/features/bulk";
import { queueSafely } from "@/lib/notify";
import { daysUntil, formatDate } from "@/lib/time";

/**
 * For clients with "gratuity reminders" switched on: tell the admins and the client's consultants when an employee is about
 * to complete five years of service (60 and 30 days before, and on the day), so the gratuity liability is not a surprise.
 */
export async function runGratuityReminders(now = new Date()): Promise<Record<string, number>> {
  const [employees, admins, assignments, isOn] = await Promise.all([
    db.employee.findMany({
      where: { status: { in: ["ACTIVE", "ON_NOTICE"] }, joinedOn: { not: null }, client: { active: true, complianceOption: { gratuity: true } } },
      select: { id: true, name: true, joinedOn: true, clientId: true, client: { select: { name: true, consultancyId: true, consultancy: { select: { plan: true } } } } },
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
    const on = gratuityDate(e.joinedOn!);
    const left = daysUntil(on, now);
    const m = gratuityMilestone(left);
    if (m === null) continue;
    if (!isOn(e.client.consultancyId, e.clientId, "compliance_calendar")) { out.featureOff++; continue; }
    const when = left === 0 ? "today" : `on ${formatDate(on)}`;
    const payload: Prisma.InputJsonValue = { title: `${e.name} completes five years ${when}`, body: `${e.client.name}. The employee becomes eligible for gratuity. Check the liability.`, href: `/app/employees/${e.id}` };
    for (const userId of new Set([...(adminsOf.get(e.client.consultancyId) ?? []), ...(staffOf.get(e.clientId) ?? [])])) {
      const res = await queueSafely({ consultancyId: e.client.consultancyId, plan: e.client.consultancy.plan, clientId: e.clientId, channel: "IN_APP", to: userId, template: "hr_reminder", payload, dedupeKey: `gratuity:${e.id}:${m}:${userId}` }, now);
      if (res === "queued") out.queued++;
      else if (res === "duplicate") out.duplicate++;
    }
  }
  return out;
}
