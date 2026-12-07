// The delivery screen (T25.3): what was sent, what is stuck or failed and why in plain words, retry, and who has unsubscribed.
import type { PrismaClient } from "@prisma/client";
import type { Ctx } from "@/lib/auth/context";
import { explainError, templatesOfKind, type Explained, type Kind } from "./rules";
import { normaliseEmail } from "./optout";

type Db = PrismaClient;
const DAY = 24 * 60 * 60 * 1000;

export interface DeliveryRow { id: string; channel: string; to: string; template: string; status: string; error: string | null; attempts: number; createdAt: Date; scheduledFor: Date; why: Explained | null }

export interface DeliveryReport {
  since: Date;
  counts: Record<string, number>;
  problems: DeliveryRow[];
  waiting: number;
}

/** Last 7 days for this consultancy: totals by status, and every message that failed or has been waiting too long, with the reason explained. */
export async function deliveryReport(db: Db, ctx: Ctx, now = new Date()): Promise<DeliveryReport> {
  const since = new Date(now.getTime() - 7 * DAY);
  const where = { consultancyId: ctx.consultancyId, channel: { in: ["EMAIL", "WHATSAPP"] as ("EMAIL" | "WHATSAPP")[] }, createdAt: { gte: since } };
  const [grouped, bad, waiting] = await Promise.all([
    db.notification.groupBy({ by: ["status"], where, _count: { _all: true } }),
    db.notification.findMany({ where: { ...where, OR: [{ status: "FAILED" }, { status: "PENDING", attempts: { gt: 0 } }, { status: "PENDING", scheduledFor: { lt: new Date(now.getTime() - 60 * 60 * 1000) } }] }, orderBy: { createdAt: "desc" }, take: 100 }),
    db.notification.count({ where: { ...where, status: "PENDING" } }),
  ]);
  const counts: Record<string, number> = {};
  for (const g of grouped) counts[g.status] = g._count._all;
  const problems = bad.map((n) => ({ id: n.id, channel: n.channel, to: n.to, template: n.template, status: n.status, error: n.error, attempts: n.attempts, createdAt: n.createdAt, scheduledFor: n.scheduledFor, why: n.error || n.status === "FAILED" ? explainError(n.channel, n.error) : null }));
  return { since, counts, problems, waiting };
}

/** Puts failed (or stuck) messages back in the queue to be tried again at once. Only this consultancy's. */
export async function retryNotifications(db: Db, ctx: Ctx, ids: string[] | "all", now = new Date()): Promise<number> {
  const base = { consultancyId: ctx.consultancyId, channel: { in: ["EMAIL", "WHATSAPP"] as ("EMAIL" | "WHATSAPP")[] } };
  const where = ids === "all" ? { ...base, status: "FAILED" as const } : { ...base, id: { in: ids.slice(0, 200) }, status: { in: ["FAILED", "PENDING"] as ("FAILED" | "PENDING")[] } };
  const r = await db.notification.updateMany({ where, data: { status: "PENDING", attempts: 0, error: null, scheduledFor: now, claimedAt: null } });
  return r.count;
}

/** Opt-outs are by address across the whole system, so an admin sees only those addresses this consultancy has emailed. */
export async function listOptOuts(db: Db, ctx: Ctx): Promise<Array<{ email: string; reason: string | null; createdAt: Date }>> {
  const mine = await db.notification.findMany({ where: { consultancyId: ctx.consultancyId, channel: "EMAIL" }, distinct: ["to"], select: { to: true }, take: 5000 });
  if (!mine.length) return [];
  return db.emailOptOut.findMany({ where: { email: { in: mine.map((m) => normaliseEmail(m.to)) } }, orderBy: { createdAt: "desc" }, take: 200 });
}

/** Someone chose to hear from us again: remove them from the unsubscribed list. */
export async function removeOptOut(db: Db, ctx: Ctx, email: string): Promise<boolean> {
  const e = normaliseEmail(email);
  const known = await db.notification.findFirst({ where: { consultancyId: ctx.consultancyId, channel: "EMAIL", to: { equals: e, mode: "insensitive" } }, select: { id: true } });
  if (!known) return false;
  const r = await db.emailOptOut.deleteMany({ where: { email: normaliseEmail(email) } });
  return r.count > 0;
}

/** The in-app inbox with a kind filter and paging by date. */
export async function inboxPage(db: Db, userId: string, o: { kind: Kind | null; unreadOnly: boolean; before: Date | null; take: number }) {
  const rows = await db.notification.findMany({
    where: { channel: "IN_APP", to: userId, status: { not: "SKIPPED" }, ...(o.unreadOnly ? { readAt: null } : {}), ...(o.kind ? { template: { in: templatesOfKind(o.kind) } } : {}), ...(o.before ? { createdAt: { lt: o.before } } : {}) },
    orderBy: { createdAt: "desc" },
    take: o.take + 1,
  });
  const more = rows.length > o.take;
  const items = rows.slice(0, o.take);
  return { items, next: more ? items[items.length - 1]?.createdAt ?? null : null };
}
