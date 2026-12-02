import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { loadFeatureCheck } from "@/lib/features/bulk";
import { queueSafely } from "@/lib/notify";
import { daysBetween, isoDate } from "@/lib/hr/dates";
import { addDays, istToday } from "@/lib/time";

/** Which reminder an open exit needs today: a week before the last day, on the last day, and once if the exit is still open three days after. */
export function exitReminder(daysToGo: number): { key: string; title: string } | null {
  if (daysToGo === 7) return { key: "week", title: "leaves in a week" };
  if (daysToGo === 0) return { key: "today", title: "last working day is today" };
  if (daysToGo === -3) return { key: "late", title: "left three days ago: complete the exit" };
  return null;
}

/** Tells the client's consultants and the admins about an exit coming up or left open. Each reminder is sent once per person (dedupe key). */
export async function runExitReminders(now = new Date()): Promise<Record<string, number>> {
  const today = istToday(now);
  const [cases, admins, assignments, isOn] = await Promise.all([
    db.exitCase.findMany({
      where: { state: "OPEN", lastWorkingOn: { gte: addDays(today, -3), lte: addDays(today, 7) }, employee: { client: { active: true } } },
      select: { id: true, lastWorkingOn: true, clientId: true, employee: { select: { id: true, name: true, client: { select: { name: true, consultancyId: true, consultancy: { select: { plan: true } } } } } } },
    }),
    db.user.findMany({ where: { role: "ADMIN", active: true }, select: { id: true, consultancyId: true } }),
    db.clientAssignment.findMany({ where: { user: { active: true } }, select: { clientId: true, userId: true } }),
    loadFeatureCheck(),
  ]);
  const adminsOf = new Map<string, string[]>();
  for (const a of admins) adminsOf.set(a.consultancyId, [...(adminsOf.get(a.consultancyId) ?? []), a.id]);
  const staffOf = new Map<string, string[]>();
  for (const a of assignments) staffOf.set(a.clientId, [...(staffOf.get(a.clientId) ?? []), a.userId]);

  const out = { exits: cases.length, queued: 0, duplicate: 0, featureOff: 0 };
  for (const c of cases) {
    const r = exitReminder(daysBetween(today, c.lastWorkingOn));
    if (!r) continue;
    const consultancyId = c.employee.client.consultancyId;
    if (!isOn(consultancyId, c.clientId, "exit")) { out.featureOff++; continue; }
    const payload: Prisma.InputJsonValue = { title: `${c.employee.name} ${r.title}`, body: `${c.employee.client.name} · last working day ${isoDate(c.lastWorkingOn)}`, href: `/app/employees/${c.employee.id}/exit` };
    for (const userId of new Set([...(adminsOf.get(consultancyId) ?? []), ...(staffOf.get(c.clientId) ?? [])])) {
      const res = await queueSafely({ consultancyId, plan: c.employee.client.consultancy.plan, clientId: c.clientId, channel: "IN_APP", to: userId, template: "hr_reminder", payload, dedupeKey: `exit:${c.id}:${r.key}:${userId}` }, now);
      if (res === "queued") out.queued++;
      else if (res === "duplicate") out.duplicate++;
    }
  }
  return out;
}
