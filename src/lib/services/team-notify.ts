// Telling the consultancy's staff that something happened on a client's side (a requisition raised, a profile reviewed).
// The requisition's recruiter hears first; if there is none, everyone assigned to the client does.
import type { Plan, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { queueSafely } from "@/lib/notify";

export async function notifyTeam(consultancyId: string, plan: Plan, clientId: string, template: string, payload: Prisma.InputJsonValue, opts: { ownerId?: string | null } = {}): Promise<void> {
  const to = opts.ownerId ? [opts.ownerId] : (await db.clientAssignment.findMany({ where: { clientId }, select: { userId: true } })).map((t) => t.userId);
  await Promise.all(to.map((userId) => queueSafely({ consultancyId, plan, clientId, channel: "IN_APP", to: userId, template, payload })));
}
