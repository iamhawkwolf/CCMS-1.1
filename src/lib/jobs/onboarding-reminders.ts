import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto/secret";
import { loadFeatureCheck } from "@/lib/features/bulk";
import { queueSafely } from "@/lib/notify";
import { daysBetween } from "@/lib/hr/dates";
import { reminderDue, requestStatus, readRequestItems } from "@/lib/hr/onboarding";
import { queueRequestMessages } from "@/lib/hr/onboarding-service";
import { istToday } from "@/lib/time";

/**
 * Two things for people who are joining:
 *  - nudges the new joiner every 2 days (5 at most) while required papers are still missing, for links sent from the app;
 *  - tells the client's consultants when someone starts within 2 days and their checklist still has open tasks.
 */
export async function runOnboardingReminders(now = new Date()): Promise<Record<string, number>> {
  const base = process.env.APP_URL?.trim().replace(/\/+$/, "") ?? "";
  const isOn = await loadFeatureCheck();
  const out = { requests: 0, reminded: 0, skippedNoLink: 0, startAlerts: 0, duplicate: 0, featureOff: 0 };

  // ── Joiner reminders ──
  const reqs = await db.docRequest.findMany({
    where: { completedAt: null, revokedAt: null, expiresAt: { gt: now }, lastReminderAt: { not: null }, remindersSent: { lt: 5 }, employee: { client: { active: true } } },
    include: { employee: { select: { id: true, name: true, phone: true, email: true, clientId: true, client: { select: { name: true, consultancy: { select: { id: true, name: true, plan: true } } } } } } },
    take: 500,
  });
  for (const r of reqs) {
    out.requests++;
    if (!reminderDue(r, now)) continue;
    const c = r.employee.client.consultancy;
    if (!isOn(c.id, r.employee.clientId, "onboarding")) { out.featureOff++; continue; }
    if (!base) { out.skippedNoLink++; continue; }
    let token: string | null = null;
    try { token = decryptSecret(r.tokenEnc); } catch { token = null; }
    if (!token) { out.skippedNoLink++; continue; }
    const groups = await db.vaultDoc.groupBy({ by: ["requestKey"], where: { requestId: r.id, deletedAt: null }, _count: { _all: true } });
    const status = requestStatus(readRequestItems(r.items), groups.map((g) => g.requestKey).filter((k): k is string => !!k));
    if (status.complete) continue;
    const q = await queueRequestMessages({ consultancyId: c.id, plan: c.plan, clientId: r.employee.clientId, consultancyName: c.name, clientName: r.employee.client.name, employee: r.employee, requestId: r.id, token, base, expiresAt: r.expiresAt, kind: "doc_request_reminder", missing: status.missingRequired.length, round: r.remindersSent + 1 }, now);
    // Counted as a reminder only if something was queued; the dedupe key makes a rerun in the same round harmless.
    if (q.whatsapp === "queued" || q.email === "queued") { out.reminded++; await db.docRequest.update({ where: { id: r.id }, data: { remindersSent: { increment: 1 }, lastReminderAt: now } }); }
    else if (q.whatsapp === "duplicate" || q.email === "duplicate") out.duplicate++;
  }

  // ── Starting soon with open tasks ──
  const today = istToday(now);
  const [people, admins, assignments] = await Promise.all([
    db.employee.findMany({
      where: { onboarding: { is: { completedAt: null } }, joinedOn: { gte: today, lte: new Date(today.getTime() + 2 * 86_400_000) }, client: { active: true } },
      select: { id: true, name: true, joinedOn: true, clientId: true, client: { select: { name: true, consultancyId: true, consultancy: { select: { plan: true } } } }, checklist: { where: { scope: "ONBOARDING", doneAt: null }, select: { id: true } } },
    }),
    db.user.findMany({ where: { role: "ADMIN", active: true }, select: { id: true, consultancyId: true } }),
    db.clientAssignment.findMany({ where: { user: { active: true } }, select: { clientId: true, userId: true } }),
  ]);
  for (const p of people) {
    if (p.checklist.length === 0) continue;
    if (!isOn(p.client.consultancyId, p.clientId, "onboarding")) { out.featureOff++; continue; }
    const days = daysBetween(today, p.joinedOn!);
    const payload: Prisma.InputJsonValue = { title: `${p.name} ${days === 0 ? "joins today" : days === 1 ? "joins tomorrow" : `joins in ${days} days`}: ${p.checklist.length} onboarding task${p.checklist.length === 1 ? " is" : "s are"} still open`, body: p.client.name, href: `/app/employees/${p.id}/onboarding` };
    const to = new Set([...admins.filter((a) => a.consultancyId === p.client.consultancyId).map((a) => a.id), ...assignments.filter((a) => a.clientId === p.clientId).map((a) => a.userId)]);
    for (const userId of to) {
      const res = await queueSafely({ consultancyId: p.client.consultancyId, plan: p.client.consultancy.plan, clientId: p.clientId, channel: "IN_APP", to: userId, template: "hr_reminder", payload, dedupeKey: `onboarding:start:${p.id}:${p.joinedOn!.toISOString().slice(0, 10)}:${days}:${userId}` }, now);
      if (res === "queued") out.startAlerts++;
      else if (res === "duplicate") out.duplicate++;
    }
  }
  return out;
}
