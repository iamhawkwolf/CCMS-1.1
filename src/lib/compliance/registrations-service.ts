// Licences and registrations, and the per-client options for the reminder-type rules (T20.3, T20.7).
import type { PrismaClient } from "@prisma/client";
import { clientScope, getClientFor, type Ctx } from "@/lib/auth/context";
import { isFeatureOn } from "@/lib/features/server";
import { parseDateInput } from "@/lib/hr/dates";
import { refreshComplianceTasks } from "@/lib/services/compliance";
import { isRegistrationKind } from "./registrations";

type Db = PrismaClient;
type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

export interface RegistrationInput { clientId: string; kind: string; number: string; issuedOn: string; expiresOn: string; note: string }

async function refreshFor(db: Db, ctx: Ctx, clientId: string): Promise<void> {
  const client = await db.client.findFirst({ where: { id: clientId, consultancyId: ctx.consultancyId }, include: { assignments: { take: 1, select: { userId: true } } } });
  if (client && (await isFeatureOn("compliance_calendar", ctx.consultancyId, ctx.plan, client.id))) await refreshComplianceTasks(client, client.assignments[0]?.userId ?? ctx.userId);
}

/** Removes the renewal tasks of a licence that nobody has finished yet (its expiry changed, or it was removed). */
async function dropOpenRenewals(db: Db, clientId: string, regId: string): Promise<void> {
  await db.task.deleteMany({ where: { clientId, complianceKind: "LICENCE", status: { not: "DONE" }, sourceKey: { startsWith: `${clientId}:LICENCE:reg-${regId}-` } } });
}

function parse(i: RegistrationInput): Result<{ kind: string; number: string | null; issuedOn: Date | null; expiresOn: Date; note: string | null }> {
  if (!isRegistrationKind(i.kind)) return { ok: false, error: "Pick the kind of licence" };
  const expiresOn = parseDateInput(i.expiresOn);
  if (!expiresOn || expiresOn === "invalid") return { ok: false, error: "Enter the day it runs out" };
  const issuedOn = parseDateInput(i.issuedOn);
  if (issuedOn === "invalid") return { ok: false, error: "Enter the issue date as a date, or leave it blank" };
  if (issuedOn && issuedOn.getTime() >= expiresOn.getTime()) return { ok: false, error: "It must run out after it was issued" };
  const number = i.number.replace(/\s+/g, " ").trim().slice(0, 60);
  return { ok: true, kind: i.kind, number: number || null, issuedOn: issuedOn ?? null, expiresOn, note: i.note.trim().slice(0, 300) || null };
}

export async function addRegistration(db: Db, ctx: Ctx, i: RegistrationInput): Promise<Result<{ id: string }>> {
  const client = await getClientFor(ctx, i.clientId);
  if (!client) return { ok: false, error: "That client was not found" };
  const p = parse(i);
  if (!p.ok) return p;
  const row = await db.clientRegistration.create({ data: { clientId: client.id, kind: p.kind, number: p.number, issuedOn: p.issuedOn, expiresOn: p.expiresOn, note: p.note } });
  await refreshFor(db, ctx, client.id);
  return { ok: true, id: row.id };
}

export async function updateRegistration(db: Db, ctx: Ctx, id: string, i: Omit<RegistrationInput, "clientId">): Promise<Result> {
  const reg = await db.clientRegistration.findFirst({ where: { id, client: clientScope(ctx) } });
  if (!reg) return { ok: false, error: "That licence was not found" };
  const p = parse({ ...i, clientId: reg.clientId });
  if (!p.ok) return p;
  await db.clientRegistration.update({ where: { id }, data: { kind: p.kind, number: p.number, issuedOn: p.issuedOn, expiresOn: p.expiresOn, note: p.note } });
  if (p.expiresOn.getTime() !== reg.expiresOn.getTime()) await dropOpenRenewals(db, reg.clientId, id);
  await refreshFor(db, ctx, reg.clientId);
  return { ok: true };
}

export async function removeRegistration(db: Db, ctx: Ctx, id: string): Promise<Result> {
  const reg = await db.clientRegistration.findFirst({ where: { id, client: clientScope(ctx) } });
  if (!reg) return { ok: false, error: "That licence was not found" };
  await dropOpenRenewals(db, reg.clientId, id);
  await db.clientRegistration.delete({ where: { id } });
  return { ok: true };
}

export interface OptionsInput { minWage: boolean; bonus: boolean; gratuity: boolean }

export async function saveOptions(db: Db, ctx: Ctx, clientId: string, o: OptionsInput): Promise<Result> {
  const client = await getClientFor(ctx, clientId);
  if (!client) return { ok: false, error: "That client was not found" };
  await db.clientComplianceOption.upsert({ where: { clientId }, create: { clientId, ...o }, update: o });
  await refreshFor(db, ctx, clientId);
  return { ok: true };
}
