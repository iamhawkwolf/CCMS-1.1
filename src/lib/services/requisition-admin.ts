// T5: database side of requisition depth. The rules are in src/lib/requisition/*; this file only loads and writes.
// Every function that takes a Ctx starts from the tenant boundary (clientScope / getClientFor in auth/context.ts).
import type { Prisma, RequisitionEventKind } from "@prisma/client";
import { db } from "@/lib/db";
import { getClientFor, visibleClientIds, type Ctx } from "@/lib/auth/context";
import { resolveFeature, type SettingMap } from "@/lib/features/resolve";
import { FEATURE_KEYS } from "@/lib/features/registry";
import { istToday } from "@/lib/time";
import { buildTimeline, type Person, type TimelineItem } from "@/lib/requisition/timeline";
import type { RequisitionDetails } from "@/lib/requisition/rules";
import { summarizePipeline, type Pipeline } from "@/lib/requisition/pipeline";

type Tx = Prisma.TransactionClient | typeof db;

export async function recordEvent(tx: Tx, requisitionId: string, kind: RequisitionEventKind, actorId: string | null, extra: { reason?: string | null; data?: Prisma.InputJsonValue } = {}): Promise<void> {
  await tx.requisitionEvent.create({ data: { requisitionId, kind, actorId, reason: extra.reason ?? null, data: extra.data } });
}

/** The columns a form can set, from parsed details. The deadline is stored as UTC midnight of the typed date, like every due date. */
export function detailsToData(d: RequisitionDetails) {
  return {
    title: d.title,
    department: d.department,
    openings: d.openings,
    source: d.source,
    location: d.location,
    experienceMin: d.experienceMin,
    experienceMax: d.experienceMax,
    skills: d.skills,
    budgetMin: d.budgetMin,
    budgetMax: d.budgetMax,
    noticeMaxDays: d.noticeMaxDays,
    deadline: d.deadline ? new Date(`${d.deadline}T00:00:00Z`) : null,
    priority: d.priority,
    notes: d.notes,
  };
}

/** One requisition the person may work on: their consultancy, a client they can see, with the requisition tracker switched on. Null otherwise. */
export async function loadRequisitionFor(ctx: Ctx, id: string) {
  const req = await db.requisition.findFirst({ where: { id, consultancyId: ctx.consultancyId } });
  if (!req || !(await getClientFor(ctx, req.clientId))) return null;
  return (await trackerClientIds(ctx, [req.clientId])).length ? req : null;
}

/** Clients (of those given) where the requisition tracker is switched on. One settings query, however many clients. */
export async function trackerClientIds(ctx: Ctx, clientIds: string[]): Promise<string[]> {
  if (clientIds.length === 0) return [];
  const rows = await db.featureSetting.findMany({ where: { consultancyId: ctx.consultancyId }, select: { scope: true, key: true, enabled: true } });
  const maps = new Map<string, SettingMap>();
  for (const r of rows) {
    if (!(FEATURE_KEYS as string[]).includes(r.key)) continue;
    const m = maps.get(r.scope) ?? {};
    (m as Record<string, boolean>)[r.key] = r.enabled;
    maps.set(r.scope, m);
  }
  const account = maps.get("ACCOUNT") ?? {};
  return clientIds.filter((id) => resolveFeature("requisition_tracker", ctx.plan, account, maps.get(id) ?? {}).enabled);
}

/** Client ids this person may see AND where requisitions are switched on. */
export async function requisitionClientIds(ctx: Ctx): Promise<string[]> {
  return trackerClientIds(ctx, await visibleClientIds(ctx));
}

/** Staff who can be the recruiter for a client: active ADMIN or CONSULTANT users assigned to that client. */
export async function eligibleOwners(ctx: Ctx, clientId: string): Promise<Array<{ id: string; name: string }>> {
  if (!(await getClientFor(ctx, clientId))) return [];
  return db.user.findMany({
    where: { consultancyId: ctx.consultancyId, active: true, role: { in: ["ADMIN", "CONSULTANT"] }, assignments: { some: { clientId } } },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
}

/** The person if they may own requisitions for this client, else null. */
export async function ownerIfEligible(ctx: Ctx, clientId: string, userId: string): Promise<{ id: string; name: string } | null> {
  return (await eligibleOwners(ctx, clientId)).find((u) => u.id === userId) ?? null;
}

/** Everything the timeline shows: this requisition's own events plus every profile's stage changes, with actor names. */
export async function loadTimeline(ctx: Ctx, requisitionId: string): Promise<TimelineItem[]> {
  const [reqEvents, profileEvents] = await Promise.all([
    db.requisitionEvent.findMany({ where: { requisitionId, requisition: { consultancyId: ctx.consultancyId } }, orderBy: { at: "desc" }, take: 300 }),
    db.profileEvent.findMany({ where: { profile: { requisitionId, requisition: { consultancyId: ctx.consultancyId } } }, orderBy: { at: "desc" }, take: 500, include: { profile: { select: { name: true } } } }),
  ]);
  const ids = [...new Set([...reqEvents.map((e) => e.actorId), ...profileEvents.map((e) => e.actorId)].filter((x): x is string => !!x))];
  const users = ids.length ? await db.user.findMany({ where: { id: { in: ids }, consultancyId: ctx.consultancyId }, select: { id: true, name: true, role: true } }) : [];
  const people = new Map<string, Person>(users.map((u) => [u.id, { name: u.name, isClient: u.role === "CLIENT_USER" }]));
  return buildTimeline(
    reqEvents.map((e) => ({ id: e.id, kind: e.kind, actorId: e.actorId, reason: e.reason, data: e.data, at: e.at })),
    profileEvents.map((e) => ({ id: e.id, profileName: e.profile.name, fromStage: e.fromStage, toStage: e.toStage, comment: e.comment, reason: e.reason, actorId: e.actorId, at: e.at })),
    people,
  );
}

export interface OverdueRequisition { id: string; title: string; clientId: string; clientName: string; deadline: Date; ownerName: string | null }

/** Open requisitions past their deadline, oldest deadline first, for the dashboard. */
export async function loadOverdueRequisitions(ctx: Ctx, now: Date): Promise<{ total: number; rows: OverdueRequisition[]; trackerOn: boolean }> {
  const ids = await requisitionClientIds(ctx);
  if (ids.length === 0) return { total: 0, rows: [], trackerOn: false };
  const where: Prisma.RequisitionWhereInput = { clientId: { in: ids }, status: "OPEN", deadline: { lt: istToday(now) } };
  const [total, rows] = await Promise.all([
    db.requisition.count({ where }),
    db.requisition.findMany({ where, orderBy: { deadline: "asc" }, take: 5, select: { id: true, title: true, clientId: true, deadline: true, client: { select: { name: true } }, owner: { select: { name: true } } } }),
  ]);
  return { total, trackerOn: true, rows: rows.map((r) => ({ id: r.id, title: r.title, clientId: r.clientId, clientName: r.client.name, deadline: r.deadline!, ownerName: r.owner?.name ?? null })) };
}

export interface HiringRow {
  id: string;
  title: string;
  status: string;
  openings: number;
  deadline: Date | null;
  ownerName: string | null;
  pipeline: Pipeline;
}
export interface HiringClient { clientId: string; clientName: string; rows: HiringRow[]; awaitingClient: number }

/** Dashboard: every client's open and on-hold requisitions with their pipeline, grouped by client, those waiting on the client first. */
export async function loadHiringByClient(ctx: Ctx, now: Date): Promise<{ clients: HiringClient[]; trackerOn: boolean }> {
  const ids = await requisitionClientIds(ctx);
  if (ids.length === 0) return { clients: [], trackerOn: false };
  const reqs = await db.requisition.findMany({
    where: { clientId: { in: ids }, status: { in: ["OPEN", "ON_HOLD"] } },
    orderBy: { createdAt: "desc" },
    take: 80,
    select: { id: true, title: true, status: true, openings: true, deadline: true, clientId: true, client: { select: { name: true } }, owner: { select: { name: true } }, profiles: { select: { stage: true, stageChangedAt: true } } },
  });
  const byClient = new Map<string, HiringClient>();
  for (const r of reqs) {
    const g = byClient.get(r.clientId) ?? { clientId: r.clientId, clientName: r.client.name, rows: [], awaitingClient: 0 };
    const pipeline = summarizePipeline(r.profiles, now);
    g.rows.push({ id: r.id, title: r.title, status: r.status, openings: r.openings, deadline: r.deadline, ownerName: r.owner?.name ?? null, pipeline });
    g.awaitingClient += pipeline.awaitingClient;
    byClient.set(r.clientId, g);
  }
  const clients = [...byClient.values()].sort((a, b) => b.awaitingClient - a.awaitingClient || a.clientName.localeCompare(b.clientName));
  return { clients, trackerOn: true };
}
