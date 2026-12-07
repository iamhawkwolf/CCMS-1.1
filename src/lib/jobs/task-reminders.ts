import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { queueSafely } from "@/lib/notify";
import { shouldEscalate } from "@/lib/tasks/rules";
import { addDays, daysUntil, formatDate, istToday } from "@/lib/time";
import { complianceBucket, STOP_AFTER_OVERDUE_DAYS, whenLabel } from "./rules";

/**
 * Your own tasks (everything that is not a filing from the compliance calendar, which has its own job): the owner is
 * reminded 7, 3 and 1 days before and on the day, then every three days while it is late. The first day a task is
 * overdue the admins are told once ("escalation"), and a task nobody owns goes to the admins from the start.
 */
export async function runTaskReminders(now = new Date()): Promise<Record<string, number>> {
  const horizon = addDays(istToday(now), 7);
  const earliest = addDays(istToday(now), -STOP_AFTER_OVERDUE_DAYS);
  const [tasks, admins] = await Promise.all([
    db.task.findMany({
      where: { status: { not: "DONE" }, complianceKind: null, dueDate: { lte: horizon, gte: earliest }, client: { active: true } },
      include: { client: { select: { name: true } }, assignee: { select: { id: true, phone: true, active: true, name: true } }, consultancy: { select: { name: true, plan: true } } },
    }),
    db.user.findMany({ where: { role: "ADMIN", active: true }, select: { id: true, phone: true, consultancyId: true } }),
  ]);
  const adminsOf = new Map<string, typeof admins>();
  for (const a of admins) adminsOf.set(a.consultancyId, [...(adminsOf.get(a.consultancyId) ?? []), a]);

  const out = { tasks: tasks.length, queued: 0, duplicate: 0, skipped: 0, escalated: 0 };
  const tally = (r: string) => { if (r === "queued") out.queued++; else if (r === "duplicate") out.duplicate++; else out.skipped++; };

  for (const t of tasks) {
    const days = daysUntil(t.dueDate, now);
    const when = whenLabel(days);
    const dueDate = formatDate(t.dueDate);
    const base = { consultancyId: t.consultancyId, plan: t.consultancy.plan, clientId: t.clientId };
    const app: Prisma.InputJsonValue = { title: t.title, client: t.client.name, dueDate, when, href: `/app/tasks/${t.id}` };

    const send = async (to: { id: string; phone: string | null }, key: string) => {
      tally(await queueSafely({ ...base, channel: "IN_APP", to: to.id, template: "compliance_alert", payload: app, dedupeKey: `${key}:app` }, now));
      if (to.phone) tally(await queueSafely({ ...base, channel: "WHATSAPP", to: to.phone, template: "compliance_alert", payload: { consultancy: t.consultancy.name, title: t.title, client: t.client.name, dueDate, when }, dedupeKey: `${key}:wa` }, now));
    };

    const bucket = complianceBucket(days);
    if (bucket) {
      const owner = t.assignee?.active ? { id: t.assignee.id, phone: t.assignee.phone } : null;
      const to = owner ? [owner] : (adminsOf.get(t.consultancyId) ?? []);
      for (const r of to) await send(r, `task:${t.id}:${bucket.key}:${r.id}`);
    }

    if (shouldEscalate(days, false, t.escalatedAt)) {
      const note: Prisma.InputJsonValue = { title: `Overdue: ${t.title}`, body: `${t.client.name} · was due ${dueDate} · ${t.assignee?.name ? `with ${t.assignee.name}` : "nobody owns it"}`, href: `/app/tasks/${t.id}` };
      for (const a of adminsOf.get(t.consultancyId) ?? []) tally(await queueSafely({ ...base, channel: "IN_APP", to: a.id, template: "hr_reminder", payload: note, dedupeKey: `task-esc:${t.id}:${a.id}` }, now));
      await db.task.update({ where: { id: t.id }, data: { escalatedAt: now } });
      out.escalated++;
    }
  }
  return out;
}
