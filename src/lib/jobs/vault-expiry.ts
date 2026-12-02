import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { loadFeatureCheck } from "@/lib/features/bulk";
import { queueSafely } from "@/lib/notify";
import { daysBetween } from "@/lib/hr/dates";
import { expiryReminder, CATEGORY_LABEL } from "@/lib/vault/rules";
import { addDays, istToday } from "@/lib/time";

/** Reminds the client's consultants and the admins when a vault document is about to expire, and once after it has. */
export async function runVaultExpiry(now = new Date()): Promise<Record<string, number>> {
  const today = istToday(now);
  const [docs, admins, assignments, isOn] = await Promise.all([
    db.vaultDoc.findMany({
      where: { deletedAt: null, expiresOn: { not: null, lte: addDays(today, 30), gte: addDays(today, -14) }, client: { active: true } },
      select: { id: true, title: true, category: true, expiresOn: true, clientId: true, consultancyId: true, client: { select: { name: true, consultancy: { select: { plan: true } } } } },
    }),
    db.user.findMany({ where: { role: "ADMIN", active: true }, select: { id: true, consultancyId: true } }),
    db.clientAssignment.findMany({ where: { user: { active: true } }, select: { clientId: true, userId: true } }),
    loadFeatureCheck(),
  ]);
  const adminsOf = new Map<string, string[]>();
  for (const a of admins) adminsOf.set(a.consultancyId, [...(adminsOf.get(a.consultancyId) ?? []), a.id]);
  const staffOf = new Map<string, string[]>();
  for (const a of assignments) staffOf.set(a.clientId, [...(staffOf.get(a.clientId) ?? []), a.userId]);

  const out = { documents: docs.length, queued: 0, duplicate: 0, featureOff: 0 };
  for (const d of docs) {
    const r = expiryReminder(daysBetween(today, d.expiresOn!));
    if (!r) continue;
    if (!isOn(d.consultancyId, d.clientId, "document_vault")) { out.featureOff++; continue; }
    const payload: Prisma.InputJsonValue = { title: `${d.title} ${r.title}`, body: `${d.client.name} · ${CATEGORY_LABEL[d.category]}`, href: `/app/vault/${d.id}` };
    for (const userId of new Set([...(adminsOf.get(d.consultancyId) ?? []), ...(staffOf.get(d.clientId) ?? [])])) {
      const res = await queueSafely({ consultancyId: d.consultancyId, plan: d.client.consultancy.plan, clientId: d.clientId, channel: "IN_APP", to: userId, template: "hr_reminder", payload, dedupeKey: `vault:${d.id}:${d.expiresOn!.toISOString().slice(0, 10)}:${r.key}:${userId}` }, now);
      if (res === "queued") out.queued++;
      else if (res === "duplicate") out.duplicate++;
    }
  }
  return out;
}
