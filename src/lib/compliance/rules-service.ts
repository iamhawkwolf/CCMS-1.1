// The rule library, database side (T20.1, T20.2, T20.6). The library is platform wide: every consultancy reads it, only the
// platform owner changes it. Until the owner imports the starter rules, the starter rules in rules.ts are used as they are.
import type { Prisma, PrismaClient } from "@prisma/client";
import { db } from "@/lib/db";
import { parseDateInput } from "@/lib/hr/dates";
import { queueSafely } from "@/lib/notify";
import { loadFeatureCheck } from "@/lib/features/bulk";
import { istToday } from "@/lib/time";
import { buildFrequency, changeSummary, parseRates, toRule, type FrequencyForm } from "./library";
import { ALL_STATES, COMPLIANCE_RULES, KIND_LABEL, codeOf, isKind, type ComplianceKind, type ComplianceRule } from "./rules";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/** The date the starter rules count from when they are imported: from the beginning. */
export const STARTER_FROM = new Date(Date.UTC(2000, 0, 1));

export async function loadRules(d: PrismaClient = db): Promise<ComplianceRule[]> {
  const rows = await d.complianceRuleDef.findMany({ where: { active: true } });
  if (rows.length === 0) return [...COMPLIANCE_RULES];
  return rows.map((r) => toRule(r)).filter((r): r is ComplianceRule => !!r);
}

export async function librarySource(d: PrismaClient = db): Promise<"library" | "starter"> {
  return (await d.complianceRuleDef.count()) > 0 ? "library" : "starter";
}

export interface RuleInput extends FrequencyForm {
  kind: string; code: string; state: string; title: string; effectiveFrom: string; rates: string; source: string; note: string; verified: boolean;
}

interface Actor { userId: string }

/** Copies the starter rules into the library so they can be edited. Only when the library is empty. */
export async function importStarter(d: PrismaClient, who: Actor): Promise<Result<{ count: number }>> {
  if ((await d.complianceRuleDef.count()) > 0) return { ok: false, error: "The library already has rules" };
  await d.complianceRuleDef.createMany({
    data: COMPLIANCE_RULES.map((r) => ({
      kind: r.kind, code: codeOf(r), state: r.state, title: r.title, frequency: r.frequency as unknown as Prisma.InputJsonValue, effectiveFrom: STARTER_FROM,
      rates: (r.rates ?? []) as unknown as Prisma.InputJsonValue, note: r.note ?? null, source: null, verified: false, createdById: who.userId,
    })),
  });
  await d.complianceRuleChange.create({ data: { kind: "PF", state: "*", action: "IMPORTED", summary: `Starter rules imported (${COMPLIANCE_RULES.length})`, effectiveFrom: STARTER_FROM, changedById: who.userId } });
  return { ok: true, count: COMPLIANCE_RULES.length };
}

function validate(i: RuleInput): Result<{ kind: ComplianceKind; code: string; state: string; title: string; effectiveFrom: Date; frequency: ComplianceRule["frequency"]; rates: ReturnType<typeof parseRates> }> {
  if (!isKind(i.kind)) return { ok: false, error: "Pick a kind" };
  if (i.kind === "LICENCE") return { ok: false, error: "Licence renewals come from each client's registrations, not from a rule" };
  const state = i.state.trim().toUpperCase();
  if (state !== "*" && !ALL_STATES[state]) return { ok: false, error: 'Pick a state, or "All states"' };
  const code = (i.code.trim() || i.kind).toUpperCase();
  if (!/^[A-Z][A-Z0-9_]{1,29}$/.test(code)) return { ok: false, error: "The rule code is letters, digits and underscores, such as TDS_RETURN" };
  const title = i.title.replace(/\s+/g, " ").trim();
  if (title.length < 3 || title.length > 100) return { ok: false, error: "Give the rule a title of 3 to 100 characters" };
  const eff = parseDateInput(i.effectiveFrom);
  if (!eff || eff === "invalid") return { ok: false, error: "Enter the date the rule takes effect" };
  const f = buildFrequency(i);
  if (!f.ok) return f;
  return { ok: true, kind: i.kind, code, state, title, effectiveFrom: eff, frequency: f.frequency, rates: parseRates(i.rates) };
}

/** A new version of a rule (or a brand new rule). History is kept: older versions stay as they were. */
export async function addVersion(d: PrismaClient, who: Actor, i: RuleInput, now = new Date()): Promise<Result<{ id: string; affected: number; updated: number }>> {
  const v = validate(i);
  if (!v.ok) return v;
  const clash = await d.complianceRuleDef.findFirst({ where: { kind: v.kind, code: v.code, state: v.state, effectiveFrom: v.effectiveFrom, active: true }, select: { id: true } });
  if (clash) return { ok: false, error: "There is already a version of this rule from that date. Edit it, or pick another date." };
  const before = await currentVersion(d, v.kind, v.code, v.state, v.effectiveFrom);
  const row = await d.complianceRuleDef.create({
    data: {
      kind: v.kind, code: v.code, state: v.state, title: v.title, frequency: v.frequency as unknown as Prisma.InputJsonValue, effectiveFrom: v.effectiveFrom, rates: v.rates as unknown as Prisma.InputJsonValue,
      source: i.source.trim().slice(0, 200) || null, note: i.note.trim().slice(0, 500) || null, verified: i.verified, verifiedOn: i.verified ? istToday(now) : null, createdById: who.userId, updatedById: who.userId,
    },
  });
  const res = await announce(d, who, { id: row.id, kind: v.kind, state: v.state, action: "CREATED", effectiveFrom: v.effectiveFrom, summary: changeSummary({ title: v.title, frequency: v.frequency, effectiveFrom: v.effectiveFrom }, before ?? undefined) }, now);
  return { ok: true, id: row.id, ...res };
}

async function currentVersion(d: PrismaClient, kind: ComplianceKind, code: string, state: string, before: Date): Promise<ComplianceRule | null> {
  const rows = await d.complianceRuleDef.findMany({ where: { kind, code, state, active: true, effectiveFrom: { lt: before } }, orderBy: { effectiveFrom: "desc" }, take: 1 });
  return rows[0] ? toRule(rows[0]) : null;
}

export type EditInput = Pick<RuleInput, "title" | "rates" | "source" | "note" | "verified"> & Partial<FrequencyForm> & { effectiveFrom?: string };

/**
 * Edits a version. Once a version is in force only its title, rates, source, note and checked mark can change; its date and
 * frequency are locked (add a newer version instead). A version that has not started yet can change all of it.
 */
export async function editVersion(d: PrismaClient, who: Actor, id: string, i: EditInput, now = new Date()): Promise<Result<{ affected: number; updated: number }>> {
  const row = await d.complianceRuleDef.findUnique({ where: { id } });
  if (!row) return { ok: false, error: "That rule was not found" };
  const today = istToday(now);
  const locked = row.effectiveFrom.getTime() <= today.getTime();
  const title = i.title.replace(/\s+/g, " ").trim();
  if (title.length < 3 || title.length > 100) return { ok: false, error: "Give the rule a title of 3 to 100 characters" };
  const data: Prisma.ComplianceRuleDefUncheckedUpdateInput = {
    title, rates: parseRates(i.rates) as unknown as Prisma.InputJsonValue, source: i.source.trim().slice(0, 200) || null, note: i.note.trim().slice(0, 500) || null, updatedById: who.userId,
    verified: i.verified, verifiedOn: i.verified ? (row.verified ? row.verifiedOn : today) : null,
  };
  let dateChanged = false;
  if (!locked && i.type) {
    const f = buildFrequency({ type: i.type, day: i.day, month: i.month, slots: i.slots });
    if (!f.ok) return f;
    const eff = parseDateInput(i.effectiveFrom);
    if (!eff || eff === "invalid") return { ok: false, error: "Enter the date the rule takes effect" };
    const clash = await d.complianceRuleDef.findFirst({ where: { id: { not: id }, kind: row.kind, code: row.code, state: row.state, effectiveFrom: eff, active: true }, select: { id: true } });
    if (clash) return { ok: false, error: "There is already a version of this rule from that date" };
    dateChanged = JSON.stringify(f.frequency) !== JSON.stringify(row.frequency) || eff.getTime() !== row.effectiveFrom.getTime();
    data.frequency = f.frequency as unknown as Prisma.InputJsonValue;
    data.effectiveFrom = eff;
  }
  const updated = await d.complianceRuleDef.update({ where: { id }, data });
  if (!dateChanged && title === row.title) return { ok: true, affected: 0, updated: 0 };
  const rule = toRule(updated);
  const res = await announce(d, who, { id, kind: row.kind, state: row.state, action: "UPDATED", effectiveFrom: updated.effectiveFrom, summary: rule ? changeSummary(rule) : `${title} updated` }, now);
  return { ok: true, ...res };
}

/** Stops a version that has not started yet from ever applying. */
export async function retireVersion(d: PrismaClient, who: Actor, id: string, now = new Date()): Promise<Result<{ affected: number; updated: number }>> {
  const row = await d.complianceRuleDef.findUnique({ where: { id } });
  if (!row || !row.active) return { ok: false, error: "That rule was not found" };
  if (row.effectiveFrom.getTime() <= istToday(now).getTime()) return { ok: false, error: "That version is already in force. Add a newer version to change it." };
  await d.complianceRuleDef.update({ where: { id }, data: { active: false, updatedById: who.userId } });
  const res = await announce(d, who, { id, kind: row.kind, state: row.state, action: "RETIRED", effectiveFrom: row.effectiveFrom, summary: `${row.title}: the version from ${row.effectiveFrom.toISOString().slice(0, 10)} was withdrawn` }, now);
  return { ok: true, ...res };
}

// ---- telling people --------------------------------------------------------------------------------------------------

interface Change { id: string; kind: ComplianceKind; state: string; action: string; effectiveFrom: Date; summary: string }

/**
 * Records the change, finds the clients it touches (their state matches and they have the registration), tells each
 * consultancy's admins once, and brings those clients' calendars up to date. Only filings still to come move.
 */
export async function announce(d: PrismaClient, who: Actor, c: Change, now = new Date()): Promise<{ affected: number; updated: number }> {
  const clients = await affectedClients(d, c.kind, c.state);
  const log = await d.complianceRuleChange.create({ data: { ruleId: c.id, kind: c.kind, state: c.state, action: c.action, summary: c.summary, effectiveFrom: c.effectiveFrom, affectedClients: clients.length, changedById: who.userId } });

  const byConsultancy = new Map<string, typeof clients>();
  for (const cl of clients) byConsultancy.set(cl.consultancyId, [...(byConsultancy.get(cl.consultancyId) ?? []), cl]);
  const [admins, consultancies] = await Promise.all([
    d.user.findMany({ where: { role: "ADMIN", active: true, consultancyId: { in: [...byConsultancy.keys()] } }, select: { id: true, consultancyId: true } }),
    d.consultancy.findMany({ where: { id: { in: [...byConsultancy.keys()] } }, select: { id: true, plan: true } }),
  ]);
  const plan = new Map(consultancies.map((x) => [x.id, x.plan]));
  for (const a of admins) {
    const mine = byConsultancy.get(a.consultancyId) ?? [];
    const names = mine.slice(0, 4).map((x) => x.name).join(", ") + (mine.length > 4 ? ` and ${mine.length - 4} more` : "");
    await queueSafely({
      consultancyId: a.consultancyId, plan: plan.get(a.consultancyId) ?? "STARTER", channel: "IN_APP", to: a.id, template: "hr_reminder",
      payload: { title: `Rule change: ${KIND_LABEL[c.kind]}${c.state === "*" ? "" : ` (${ALL_STATES[c.state] ?? c.state})`}`, body: `${c.summary}. ${mine.length} of your clients ${mine.length === 1 ? "is" : "are"} affected: ${names}. Filings still to come are updated.`, href: "/app/compliance/rules" },
      dedupeKey: `rule-change:${log.id}:${a.id}`,
    }, now);
  }

  const isOn = await loadFeatureCheck();
  const rules = await loadRules(d);
  const { refreshComplianceTasks } = await import("@/lib/services/compliance"); // loaded here: services/compliance imports this file
  let updated = 0;
  for (const cl of clients) {
    if (!isOn(cl.consultancyId, cl.id, "compliance_calendar")) continue;
    updated += (await refreshComplianceTasks(cl, cl.assignments[0]?.userId ?? null, now, rules, d)).updated;
  }
  return { affected: clients.length, updated };
}

/** Active clients a rule of this kind and state applies to: right state, and they have the registration (or the option) switched on. */
export async function affectedClients(d: PrismaClient, kind: ComplianceKind, state: string) {
  const clients = await d.client.findMany({ where: { active: true, ...(state === "*" ? {} : { state }) }, include: { complianceOption: true, assignments: { take: 1, select: { userId: true } } } });
  return clients.filter((c) => ({ PF: !!c.pfNumber, ESI: !!c.esiNumber, PT: !!c.ptNumber, TDS: !!c.tan, LWF: !!c.lwfNumber, BONUS: !!c.complianceOption?.bonus, MINWAGE: !!c.complianceOption?.minWage, LICENCE: false })[kind]);
}
