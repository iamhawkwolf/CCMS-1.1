// Leave and holidays, database side (T16). Staff reach everything through clientScope (via employeeFor / getClientFor);
// an employee reaches only their own record through a private link.
import type { Plan, PrismaClient } from "@prisma/client";
import { clientScope, getClientFor, type Ctx } from "@/lib/auth/context";
import { queueSafely } from "@/lib/notify";
import { hashToken, newToken } from "@/lib/team/invites";
import { formatDate, istToday } from "@/lib/time";
import { addVersion, storeNewDoc, type UploadedFile } from "@/lib/vault/service";
import { addDaysUtc, isoDate, utcDate } from "./dates";
import {
  DEFAULT_LEAVE_TYPES, balanceProblem, carryPlan, entitlementPlan, fixedHolidays, leaveDays, leaveYearOf, monthUsage, parseHolidayText, parseLeaveType, parseMonth, parseRequest, parseWeekOffs, previousYear, rangesOverlap, round2, sumDays,
  type LeaveTypeRules, type PlannedEntry,
} from "./leave";
import { employeeFor, type Result } from "./service";

type Db = PrismaClient;
const num = (d: { toString(): string } | number | null | undefined): number => (d === null || d === undefined ? 0 : Number(d.toString()));

export interface LeaveConfig { yearStartMonth: number; weekOffs: number[] }

export async function configFor(db: Db, clientId: string): Promise<LeaveConfig> {
  const s = await db.leaveSettings.findUnique({ where: { clientId } });
  return { yearStartMonth: s?.yearStartMonth ?? 1, weekOffs: parseWeekOffs(s?.weekOffs) };
}

export async function holidayKeys(db: Db, clientId: string, from: Date, to: Date): Promise<Set<string>> {
  const rows = await db.holiday.findMany({ where: { clientId, date: { gte: from, lte: to } }, select: { date: true } });
  return new Set(rows.map((r) => isoDate(r.date)));
}

type TypeRow = { annualDays: unknown; accrual: "UPFRONT" | "MONTHLY"; carryForwardMax: unknown; maxBalance: unknown; paid: boolean };
export const rulesOf = (t: TypeRow): LeaveTypeRules => ({ annualDays: num(t.annualDays as number), accrual: t.accrual, carryForwardMax: num(t.carryForwardMax as number), maxBalance: t.maxBalance === null ? null : num(t.maxBalance as number), paid: t.paid });

export const typesFor = (db: Db, clientId: string, activeOnly = true) => db.leaveType.findMany({ where: { clientId, ...(activeOnly ? { active: true } : {}) }, orderBy: [{ sortOrder: "asc" }, { code: "asc" }] });

// ── Entitlements ─────────────────────────────────────────────────────────────

/**
 * Makes sure each person's ledger holds what their client's policy gives them up to `today`: the yearly grant or monthly
 * credits, and the carry-forward when a new leave year has started. Safe to run any number of times (each entry has a key).
 * People with no history get this year only; an opening balance from before is entered as an adjustment.
 */
export async function ensureEntitlements(db: Db, employees: Array<{ id: string; clientId: string; joinedOn: Date | null; status: string }>, today: Date): Promise<number> {
  const active = employees.filter((e) => e.status !== "EXITED");
  if (active.length === 0) return 0;
  const clientIds = [...new Set(active.map((e) => e.clientId))];
  const [settings, types, ledger] = await Promise.all([
    db.leaveSettings.findMany({ where: { clientId: { in: clientIds } } }),
    db.leaveType.findMany({ where: { clientId: { in: clientIds }, active: true, paid: true, annualDays: { gt: 0 } } }),
    db.leaveLedger.findMany({ where: { employeeId: { in: active.map((e) => e.id) } }, select: { employeeId: true, leaveTypeId: true, date: true, days: true, refKey: true } }),
  ]);
  const cfg = new Map(settings.map((s) => [s.clientId, s.yearStartMonth]));
  const byEmp = new Map<string, typeof ledger>();
  for (const l of ledger) byEmp.set(l.employeeId, [...(byEmp.get(l.employeeId) ?? []), l]);
  const rows: Array<{ employeeId: string; leaveTypeId: string } & PlannedEntry> = [];
  for (const e of active) {
    const startMonth = cfg.get(e.clientId) ?? 1;
    const year = leaveYearOf(today, startMonth), prev = previousYear(year, startMonth);
    const mine = byEmp.get(e.id) ?? [];
    for (const t of types.filter((x) => x.clientId === e.clientId)) {
      const rules = rulesOf(t);
      const own = mine.filter((l) => l.leaveTypeId === t.id);
      const existing = new Set(own.map((l) => l.refKey).filter((k): k is string => !!k));
      const planned: PlannedEntry[] = [];
      const prevRows = own.filter((l) => l.date.getTime() >= prev.start.getTime() && l.date.getTime() <= prev.end.getTime());
      if (prevRows.length > 0) planned.push(...carryPlan({ employeeId: e.id, typeId: t.id, rules, closing: sumDays(prevRows.map((l) => num(l.days))), from: prev, to: year, existing }));
      const balance = round2(sumDays(own.map((l) => num(l.days))) + sumDays(planned.map((p) => p.days)));
      planned.push(...entitlementPlan({ employeeId: e.id, typeId: t.id, rules, joinedOn: e.joinedOn, year, today, existing, balance }));
      for (const p of planned) rows.push({ employeeId: e.id, leaveTypeId: t.id, ...p });
    }
  }
  if (rows.length === 0) return 0;
  const res = await db.leaveLedger.createMany({ data: rows.map((r) => ({ employeeId: r.employeeId, leaveTypeId: r.leaveTypeId, date: r.date, kind: r.kind, days: r.days, note: r.note, refKey: r.refKey })), skipDuplicates: true });
  return res.count;
}

export interface BalanceRow { typeId: string; code: string; name: string; paid: boolean; balance: number; pending: number; takenThisYear: number }

export async function balancesFor(db: Db, employee: { id: string; clientId: string; joinedOn: Date | null; status: string }, today: Date): Promise<BalanceRow[]> {
  await ensureEntitlements(db, [employee], today);
  const cfg = await configFor(db, employee.clientId);
  const year = leaveYearOf(today, cfg.yearStartMonth);
  const [types, ledger, pending] = await Promise.all([
    typesFor(db, employee.clientId, false),
    db.leaveLedger.findMany({ where: { employeeId: employee.id }, select: { leaveTypeId: true, kind: true, date: true, days: true } }),
    db.leaveRequest.findMany({ where: { employeeId: employee.id, status: "PENDING" }, select: { leaveTypeId: true, days: true } }),
  ]);
  return types.filter((t) => t.active || ledger.some((l) => l.leaveTypeId === t.id)).map((t) => {
    const own = ledger.filter((l) => l.leaveTypeId === t.id);
    const taken = own.filter((l) => (l.kind === "USED" || l.kind === "RETURNED") && l.date.getTime() >= year.start.getTime() && l.date.getTime() <= year.end.getTime());
    return { typeId: t.id, code: t.code, name: t.name, paid: t.paid, balance: sumDays(own.map((l) => num(l.days))), pending: sumDays(pending.filter((p) => p.leaveTypeId === t.id).map((p) => num(p.days))), takenThisYear: -sumDays(taken.map((l) => num(l.days))) };
  });
}

// ── Requests ─────────────────────────────────────────────────────────────────

export interface RequestRaw { leaveTypeId?: string; from?: string; to?: string; half?: string; reason?: string }

type Emp = NonNullable<Awaited<ReturnType<typeof employeeFor>>>;

async function createRequest(db: Db, e: Emp, raw: RequestRaw, o: { via: "HR" | "LINK"; actorId: string | null; maxBackDays: number }, now: Date): Promise<Result<{ id: string; days: number }>> {
  if (e.status === "EXITED") return { ok: false, error: "This person has left" };
  const type = await db.leaveType.findFirst({ where: { id: raw.leaveTypeId ?? "", clientId: e.clientId, active: true } });
  if (!type) return { ok: false, error: "Choose a type of leave" };
  const today = istToday(now);
  const parsed = parseRequest(raw, today, o.maxBackDays);
  if (!parsed.ok) return parsed;
  const { from, to, half, reason } = parsed.data;
  const cfg = await configFor(db, e.clientId);
  const holidays = await holidayKeys(db, e.clientId, from, to);
  const days = leaveDays(from, to, half, cfg.weekOffs, holidays);
  const bal = (await balancesFor(db, e, today)).find((b) => b.typeId === type.id);
  const problem = balanceProblem(type, days, (bal?.balance ?? 0) - (bal?.pending ?? 0));
  if (problem) return { ok: false, error: bal?.pending ? `${problem} (${bal.pending} more days are waiting for approval)` : problem };
  const clash = await db.leaveRequest.findFirst({ where: { employeeId: e.id, status: { in: ["PENDING", "APPROVED"] }, fromDate: { lte: to }, toDate: { gte: from } }, select: { fromDate: true, toDate: true } });
  if (clash && rangesOverlap({ from, to }, { from: clash.fromDate, to: clash.toDate })) return { ok: false, error: `There is already leave from ${formatDate(clash.fromDate)} to ${formatDate(clash.toDate)} that overlaps these dates` };
  const r = await db.leaveRequest.create({ data: { employeeId: e.id, clientId: e.clientId, leaveTypeId: type.id, fromDate: from, toDate: to, half, days, reason: reason || null, viaLink: o.via === "LINK", createdById: o.actorId, createdAt: now } });
  return { ok: true, id: r.id, days };
}

/** HR enters a request for someone; with `approveNow` it is approved at once. */
export async function enterRequest(db: Db, ctx: Ctx, employeeId: string, raw: RequestRaw, approveNow: boolean, now = new Date()): Promise<Result<{ id: string; days: number }>> {
  const e = await employeeFor(db, ctx, employeeId);
  if (!e) return { ok: false, error: "Employee not found" };
  const res = await createRequest(db, e, raw, { via: "HR", actorId: ctx.userId, maxBackDays: 365 }, now);
  if (!res.ok || !approveNow) return res;
  const dec = await decide(db, ctx, res.id, "APPROVED", "", now);
  return dec.ok ? res : { ok: false, error: `Saved as pending, but it could not be approved: ${dec.error}` };
}

const requestScope = (ctx: Ctx) => ({ employee: { client: clientScope(ctx) } });

export async function decide(db: Db, ctx: Ctx, requestId: string, outcome: "APPROVED" | "REJECTED", note: string, now = new Date()): Promise<Result<{ employeeId: string }>> {
  const r = await db.leaveRequest.findFirst({ where: { id: requestId, ...requestScope(ctx) }, include: { leaveType: true, employee: { select: { id: true, clientId: true, joinedOn: true, status: true, name: true, phone: true, email: true } } } });
  if (!r) return { ok: false, error: "Request not found" };
  if (r.status !== "PENDING") return { ok: false, error: `This request is already ${r.status.toLowerCase()}` };
  const decisionNote = note.replace(/\s+/g, " ").trim().slice(0, 200) || null;
  const days = num(r.days);
  if (outcome === "APPROVED") {
    const bal = (await balancesFor(db, r.employee, istToday(now))).find((b) => b.typeId === r.leaveTypeId);
    if (r.leaveType.paid && days > (bal?.balance ?? 0) + 1e-9) return { ok: false, error: `The balance is ${round2(bal?.balance ?? 0)} days, less than the ${days} asked. Adjust the balance on the employee's leave page first, or reject.` };
    const claimed = await db.leaveRequest.updateMany({ where: { id: requestId, status: "PENDING" }, data: { status: "APPROVED", decidedById: ctx.userId, decidedAt: now, decisionNote } });
    if (claimed.count !== 1) return { ok: false, error: "Someone else just decided this request" };
    await db.leaveLedger.createMany({ data: [{ employeeId: r.employeeId, leaveTypeId: r.leaveTypeId, date: r.fromDate, kind: "USED", days: -days, note: `${formatDate(r.fromDate)}${isoDate(r.fromDate) === isoDate(r.toDate) ? "" : ` to ${formatDate(r.toDate)}`}`, refKey: `used:${r.id}`, requestId: r.id, createdById: ctx.userId }], skipDuplicates: true });
  } else {
    const claimed = await db.leaveRequest.updateMany({ where: { id: requestId, status: "PENDING" }, data: { status: "REJECTED", decidedById: ctx.userId, decidedAt: now, decisionNote } });
    if (claimed.count !== 1) return { ok: false, error: "Someone else just decided this request" };
  }
  await notifyDecision(ctx, r, outcome, decisionNote, now);
  return { ok: true, employeeId: r.employeeId };
}

/** Cancels a pending request, or an approved one (the days go back to the balance). */
export async function cancelRequest(db: Db, ctx: Ctx, requestId: string, now = new Date()): Promise<Result<{ employeeId: string }>> {
  const r = await db.leaveRequest.findFirst({ where: { id: requestId, ...requestScope(ctx) } });
  if (!r) return { ok: false, error: "Request not found" };
  if (r.status !== "PENDING" && r.status !== "APPROVED") return { ok: false, error: "Only a waiting or approved request can be cancelled" };
  const claimed = await db.leaveRequest.updateMany({ where: { id: requestId, status: r.status }, data: { status: "CANCELLED", decidedById: ctx.userId, decidedAt: now } });
  if (claimed.count !== 1) return { ok: false, error: "That request just changed. Reload the page." };
  if (r.status === "APPROVED") await db.leaveLedger.createMany({ data: [{ employeeId: r.employeeId, leaveTypeId: r.leaveTypeId, date: r.fromDate, kind: "RETURNED", days: num(r.days), note: "Leave cancelled", refKey: `returned:${r.id}`, requestId: r.id, createdById: ctx.userId }], skipDuplicates: true });
  return { ok: true, employeeId: r.employeeId };
}

export async function adjustBalance(db: Db, ctx: Ctx, employeeId: string, typeId: string, days: number, note: string): Promise<Result> {
  const e = await employeeFor(db, ctx, employeeId);
  if (!e) return { ok: false, error: "Employee not found" };
  const type = await db.leaveType.findFirst({ where: { id: typeId, clientId: e.clientId } });
  if (!type) return { ok: false, error: "Choose a type of leave" };
  if (!Number.isFinite(days) || days === 0 || Math.abs(days) > 365) return { ok: false, error: "Enter the days to add (or a minus number to take away), up to 365" };
  const why = note.replace(/\s+/g, " ").trim();
  if (why.length < 3 || why.length > 150) return { ok: false, error: "Say why in 3 to 150 characters, for the record" };
  await db.leaveLedger.create({ data: { employeeId, leaveTypeId: typeId, date: istToday(new Date()), kind: "ADJUST", days: round2(days), note: why, createdById: ctx.userId } });
  return { ok: true };
}

// ── Messages ─────────────────────────────────────────────────────────────────

type DecisionSubject = { id: string; fromDate: Date; toDate: Date; leaveType: { name: string }; employee: { name: string; phone: string | null; email: string | null; clientId: string } };

async function notifyDecision(ctx: Ctx, r: DecisionSubject, outcome: "APPROVED" | "REJECTED", note: string | null, now: Date): Promise<void> {
  const dates = isoDate(r.fromDate) === isoDate(r.toDate) ? formatDate(r.fromDate) : `${formatDate(r.fromDate)} to ${formatDate(r.toDate)}`;
  const payload = { name: r.employee.name.split(/\s+/)[0] ?? r.employee.name, type: r.leaveType.name, dates, outcome: outcome === "APPROVED" ? "approved" : "not approved", note: note ?? "" };
  const common = { consultancyId: ctx.consultancyId, plan: ctx.plan, clientId: r.employee.clientId };
  if (r.employee.phone) await queueSafely({ ...common, channel: "WHATSAPP", to: r.employee.phone, template: "leave_decision", payload, dedupeKey: `leave:${r.id}:decision:wa` }, now);
  if (r.employee.email) await queueSafely({ ...common, channel: "EMAIL", to: r.employee.email, template: "leave_decision", payload, dedupeKey: `leave:${r.id}:decision:em` }, now);
}

async function notifyStaff(db: Db, e: { id: string; name: string; clientId: string }, consultancyId: string, plan: Plan, days: number, typeName: string, requestId: string, now: Date): Promise<void> {
  const [admins, assigned] = await Promise.all([
    db.user.findMany({ where: { consultancyId, role: "ADMIN", active: true }, select: { id: true } }),
    db.clientAssignment.findMany({ where: { clientId: e.clientId, user: { active: true } }, select: { userId: true } }),
  ]);
  for (const userId of new Set([...admins.map((a) => a.id), ...assigned.map((a) => a.userId)])) {
    await queueSafely({ consultancyId, plan, clientId: e.clientId, channel: "IN_APP", to: userId, template: "hr_reminder", payload: { title: `${e.name} asked for ${days} day${days === 1 ? "" : "s"} of ${typeName}`, body: "Waiting for your decision.", href: "/app/leave" }, dedupeKey: `leave:${requestId}:new:${userId}` }, now);
  }
}

// ── The employee's own link ──────────────────────────────────────────────────

export const leaveLink = (base: string, token: string): string => `${base}/l/${token}`;

export async function createLeaveLink(db: Db, ctx: Ctx, employeeId: string, days: number, now = new Date()): Promise<Result<{ token: string; expiresAt: Date; employee: Emp }>> {
  const e = await employeeFor(db, ctx, employeeId);
  if (!e) return { ok: false, error: "Employee not found" };
  if (e.status === "EXITED") return { ok: false, error: "This person has left" };
  if (![30, 90, 180, 365].includes(days)) return { ok: false, error: "Choose how long the link should work" };
  const token = newToken();
  const expiresAt = new Date(now.getTime() + days * 86_400_000);
  // One live link per person: a new one replaces the old, so a link that was shared by mistake can be killed by making another.
  await db.leaveLink.updateMany({ where: { employeeId, revokedAt: null }, data: { revokedAt: now } });
  await db.leaveLink.create({ data: { employeeId, tokenHash: hashToken(token), expiresAt, createdById: ctx.userId, createdAt: now } });
  return { ok: true, token, expiresAt, employee: e };
}

export async function revokeLeaveLinks(db: Db, ctx: Ctx, employeeId: string, now = new Date()): Promise<Result> {
  if (!(await employeeFor(db, ctx, employeeId))) return { ok: false, error: "Employee not found" };
  await db.leaveLink.updateMany({ where: { employeeId, revokedAt: null }, data: { revokedAt: now } });
  return { ok: true };
}

export async function queueLeaveLink(m: { ctx: Ctx; employee: Emp; token: string; base: string; expiresAt: Date }, now = new Date()): Promise<string> {
  const link = leaveLink(m.base, m.token);
  const first = m.employee.name.split(/\s+/)[0] ?? m.employee.name;
  const common = { consultancyId: m.ctx.consultancyId, plan: m.ctx.plan, clientId: m.employee.clientId };
  const key = `leavelink:${m.employee.id}:${now.getTime()}`;
  const wa = m.employee.phone ? await queueSafely({ ...common, channel: "WHATSAPP", to: m.employee.phone, template: "leave_link", payload: { name: first, consultancy: m.ctx.consultancyName, link, expires: formatDate(m.expiresAt) }, dedupeKey: `${key}:wa` }, now) : "none";
  const em = m.employee.email ? await queueSafely({ ...common, channel: "EMAIL", to: m.employee.email, template: "leave_link", payload: { name: first, consultancy: m.ctx.consultancyName, expires: formatDate(m.expiresAt), href: `/l/${m.token}` }, dedupeKey: `${key}:em` }, now) : "none";
  return [wa === "queued" ? "WhatsApp" : "", em === "queued" ? "email" : ""].filter(Boolean).join(" and ");
}

export type PublicLeave =
  | {
    ok: true; employee: Emp; employeeId: string; firstName: string; clientName: string; expiresAt: Date; weekOffs: number[];
    consultancy: { id: string; name: string; plan: Plan; logoKey: string | null; logoUpdatedAt: Date | null; brandColor: string | null };
    balances: BalanceRow[]; types: Array<{ id: string; code: string; name: string }>;
    requests: Array<{ id: string; typeName: string; fromDate: Date; toDate: Date; days: number; half: boolean; status: string; decisionNote: string | null }>;
  }
  | { ok: false; reason: "invalid" | "expired" | "withdrawn" };

export async function lookupLeaveLink(db: Db, token: string, now = new Date(), markUsed = true): Promise<PublicLeave> {
  if (!token || token.length > 200) return { ok: false, reason: "invalid" };
  const link = await db.leaveLink.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!link) return { ok: false, reason: "invalid" };
  if (link.revokedAt) return { ok: false, reason: "withdrawn" };
  if (link.expiresAt.getTime() <= now.getTime()) return { ok: false, reason: "expired" };
  const e = await db.employee.findUnique({ where: { id: link.employeeId }, include: { client: { select: { id: true, name: true, state: true, pfNumber: true, esiNumber: true, consultancy: { select: { id: true, name: true, plan: true, logoKey: true, logoUpdatedAt: true, brandColor: true } } } } } });
  if (!e || e.status === "EXITED") return { ok: false, reason: "withdrawn" };
  if (markUsed) await db.leaveLink.update({ where: { id: link.id }, data: { lastUsedAt: now, uses: { increment: 1 } } });
  const [balances, types, requests, cfg] = await Promise.all([
    balancesFor(db, e, istToday(now)),
    typesFor(db, e.clientId),
    db.leaveRequest.findMany({ where: { employeeId: e.id }, orderBy: { fromDate: "desc" }, take: 10, include: { leaveType: { select: { name: true } } } }),
    configFor(db, e.clientId),
  ]);
  const { consultancy, ...client } = e.client;
  return {
    ok: true, employee: { ...e, client } as Emp, employeeId: e.id, firstName: e.name.split(/\s+/)[0] ?? e.name, clientName: client.name, expiresAt: link.expiresAt, weekOffs: cfg.weekOffs, consultancy,
    balances: balances.filter((b) => b.paid), types: types.map((t) => ({ id: t.id, code: t.code, name: t.name })),
    requests: requests.map((r) => ({ id: r.id, typeName: r.leaveType.name, fromDate: r.fromDate, toDate: r.toDate, days: num(r.days), half: r.half, status: r.status, decisionNote: r.decisionNote })),
  };
}

export async function requestViaLink(db: Db, token: string, raw: RequestRaw, now = new Date()): Promise<Result<{ days: number }>> {
  const found = await lookupLeaveLink(db, token, now, false);
  if (!found.ok) return { ok: false, error: found.reason === "expired" ? "This link has expired. Ask your HR contact for a new one." : "This link is not available." };
  const open = await db.leaveRequest.count({ where: { employeeId: found.employeeId, status: "PENDING" } });
  if (open >= 5) return { ok: false, error: "You already have 5 requests waiting. Please wait for those to be decided." };
  const res = await createRequest(db, found.employee, raw, { via: "LINK", actorId: null, maxBackDays: 14 }, now);
  if (!res.ok) return res;
  const type = await db.leaveType.findUnique({ where: { id: raw.leaveTypeId ?? "" }, select: { name: true } });
  await notifyStaff(db, found.employee, found.consultancy.id, found.consultancy.plan, res.days, type?.name ?? "leave", res.id, now);
  return { ok: true, days: res.days };
}

export async function withdrawViaLink(db: Db, token: string, requestId: string): Promise<Result> {
  const found = await lookupLeaveLink(db, token, new Date(), false);
  if (!found.ok) return { ok: false, error: "This link is not available." };
  const r = await db.leaveRequest.updateMany({ where: { id: requestId, employeeId: found.employeeId, status: "PENDING" }, data: { status: "CANCELLED", decidedAt: new Date() } });
  return r.count === 1 ? { ok: true } : { ok: false, error: "Only a request that is still waiting can be withdrawn. Ask HR to cancel it." };
}

// ── Calendar and summary ─────────────────────────────────────────────────────

export async function calendarData(db: Db, ctx: Ctx, clientId: string, month: Date) {
  const client = await getClientFor(ctx, clientId);
  if (!client) return null;
  const end = addDaysUtc(utcDate(month.getUTCFullYear(), month.getUTCMonth() + 2, 1), -1);
  const [cfg, holidays, requests] = await Promise.all([
    configFor(db, clientId),
    db.holiday.findMany({ where: { clientId, date: { gte: month, lte: end } }, orderBy: { date: "asc" } }),
    db.leaveRequest.findMany({ where: { clientId, status: { in: ["PENDING", "APPROVED"] }, fromDate: { lte: end }, toDate: { gte: month }, ...requestScope(ctx) }, include: { employee: { select: { id: true, name: true } }, leaveType: { select: { code: true } } }, orderBy: { fromDate: "asc" } }),
  ]);
  return { client, cfg, holidays, requests, end };
}

export async function summaryData(db: Db, ctx: Ctx, clientId: string, month: Date, today: Date) {
  const client = await getClientFor(ctx, clientId);
  if (!client) return null;
  const end = addDaysUtc(utcDate(month.getUTCFullYear(), month.getUTCMonth() + 2, 1), -1);
  const [cfg, types, employees, requests, holidays] = await Promise.all([
    configFor(db, clientId),
    typesFor(db, clientId),
    db.employee.findMany({ where: { clientId, client: clientScope(ctx), status: { not: "EXITED" } }, orderBy: { name: "asc" }, select: { id: true, name: true, empCode: true, clientId: true, joinedOn: true, status: true } }),
    db.leaveRequest.findMany({ where: { clientId, status: "APPROVED", fromDate: { lte: end }, toDate: { gte: month } }, select: { employeeId: true, leaveTypeId: true, fromDate: true, toDate: true, half: true } }),
    holidayKeys(db, clientId, month, end),
  ]);
  await ensureEntitlements(db, employees, today);
  const ledger = await db.leaveLedger.findMany({ where: { employeeId: { in: employees.map((e) => e.id) } }, select: { employeeId: true, leaveTypeId: true, days: true } });
  const bal = new Map<string, number>();
  for (const l of ledger) bal.set(`${l.employeeId}:${l.leaveTypeId}`, round2((bal.get(`${l.employeeId}:${l.leaveTypeId}`) ?? 0) + num(l.days)));
  const usage = monthUsage(requests.map((r) => ({ employeeId: r.employeeId, typeId: r.leaveTypeId, from: r.fromDate, to: r.toDate, half: r.half })), month, cfg.weekOffs, holidays);
  return { client, cfg, types, employees, usage, balance: bal };
}

// ── Policy: settings, types, holidays ────────────────────────────────────────

export async function saveSettings(db: Db, ctx: Ctx, clientId: string, yearStartMonth: number, weekOffs: number[]): Promise<Result> {
  if (!(await getClientFor(ctx, clientId))) return { ok: false, error: "That client was not found" };
  if (![1, 4].includes(yearStartMonth)) return { ok: false, error: "The leave year starts in January or April" };
  const offs = [...new Set(weekOffs.filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))].sort();
  if (offs.length === 0 || offs.length > 3) return { ok: false, error: "Choose one to three weekly off days" };
  const data = { yearStartMonth, weekOffs: offs.join(",") };
  await db.leaveSettings.upsert({ where: { clientId }, create: { clientId, ...data }, update: data });
  return { ok: true };
}

export async function useStandardTypes(db: Db, ctx: Ctx, clientId: string): Promise<Result<{ created: number }>> {
  if (!(await getClientFor(ctx, clientId))) return { ok: false, error: "That client was not found" };
  if ((await db.leaveType.count({ where: { clientId } })) > 0) return { ok: false, error: "This client already has leave types" };
  await db.leaveType.createMany({ data: DEFAULT_LEAVE_TYPES.map((t) => ({ clientId, code: t.code, name: t.name, annualDays: t.annualDays, accrual: t.accrual, carryForwardMax: t.carryForwardMax, maxBalance: t.maxBalance, paid: t.paid, sortOrder: t.sortOrder })) });
  return { ok: true, created: DEFAULT_LEAVE_TYPES.length };
}

export async function saveLeaveType(db: Db, ctx: Ctx, clientId: string, id: string | null, raw: Record<string, string>): Promise<Result> {
  if (!(await getClientFor(ctx, clientId))) return { ok: false, error: "That client was not found" };
  const p = parseLeaveType(raw);
  if (!p.ok) return p;
  const d = p.data;
  const taken = await db.leaveType.findFirst({ where: { clientId, code: d.code, ...(id ? { id: { not: id } } : {}) }, select: { id: true } });
  if (taken) return { ok: false, error: `The code ${d.code} is already used at this client` };
  const data = { code: d.code, name: d.name, annualDays: d.annualDays, accrual: d.accrual, carryForwardMax: d.carryForwardMax, maxBalance: d.maxBalance, paid: d.paid, active: raw.active !== "off" };
  if (id) {
    const r = await db.leaveType.updateMany({ where: { id, clientId }, data });
    if (r.count !== 1) return { ok: false, error: "Leave type not found" };
  } else {
    const last = await db.leaveType.aggregate({ where: { clientId }, _max: { sortOrder: true } });
    await db.leaveType.create({ data: { clientId, ...data, sortOrder: (last._max.sortOrder ?? -1) + 1 } });
  }
  return { ok: true };
}

/** Removes a leave type nobody has used; one with requests is switched off instead so history stays. */
export async function removeLeaveType(db: Db, ctx: Ctx, id: string): Promise<Result<{ how: "deleted" | "switched off" }>> {
  const t = await db.leaveType.findFirst({ where: { id, client: clientScope(ctx) }, select: { id: true } });
  if (!t) return { ok: false, error: "Leave type not found" };
  if ((await db.leaveRequest.count({ where: { leaveTypeId: id } })) > 0) {
    await db.leaveType.update({ where: { id }, data: { active: false } });
    return { ok: true, how: "switched off" };
  }
  await db.leaveType.delete({ where: { id } });
  return { ok: true, how: "deleted" };
}

export async function addHolidays(db: Db, ctx: Ctx, clientId: string, text: string): Promise<Result<{ added: number; skipped: number }>> {
  if (!(await getClientFor(ctx, clientId))) return { ok: false, error: "That client was not found" };
  const { items, errors } = parseHolidayText(text);
  if (errors.length) return { ok: false, error: errors.slice(0, 6).join("\n") };
  if (items.length === 0) return { ok: false, error: "Add at least one holiday, one per line like 2026-11-08 | Diwali" };
  const r = await db.holiday.createMany({ data: items.map((i) => ({ clientId, date: i.date, name: i.name })), skipDuplicates: true });
  return { ok: true, added: r.count, skipped: items.length - r.count };
}

export async function addFixedHolidays(db: Db, ctx: Ctx, clientId: string, year: number): Promise<Result<{ added: number; skipped: number }>> {
  const client = await getClientFor(ctx, clientId);
  if (!client) return { ok: false, error: "That client was not found" };
  if (!Number.isInteger(year) || year < 2020 || year > 2100) return { ok: false, error: "Choose a year" };
  const items = fixedHolidays(year, client.state);
  const r = await db.holiday.createMany({ data: items.map((i) => ({ clientId, date: i.date, name: i.name })), skipDuplicates: true });
  return { ok: true, added: r.count, skipped: items.length - r.count };
}

export async function copyHolidays(db: Db, ctx: Ctx, fromClientId: string, toClientId: string, year: number): Promise<Result<{ added: number; skipped: number }>> {
  const [a, b] = await Promise.all([getClientFor(ctx, fromClientId), getClientFor(ctx, toClientId)]);
  if (!a || !b || a.id === b.id) return { ok: false, error: "Choose a different client to copy from" };
  const rows = await db.holiday.findMany({ where: { clientId: a.id, date: { gte: utcDate(year, 1, 1), lte: utcDate(year, 12, 31) } } });
  if (rows.length === 0) return { ok: false, error: `${a.name} has no holidays in ${year}` };
  const r = await db.holiday.createMany({ data: rows.map((h) => ({ clientId: b.id, date: h.date, name: h.name })), skipDuplicates: true });
  return { ok: true, added: r.count, skipped: rows.length - r.count };
}

export async function deleteHoliday(db: Db, ctx: Ctx, id: string): Promise<Result> {
  const r = await db.holiday.deleteMany({ where: { id, client: clientScope(ctx) } });
  return r.count === 1 ? { ok: true } : { ok: false, error: "Holiday not found" };
}

// ── Attendance files (T16.6) ─────────────────────────────────────────────────

/** The month's attendance file for a client: the first upload creates the document, later ones become new versions. */
export async function uploadAttendance(db: Db, ctx: Ctx, clientId: string, monthText: string, file: UploadedFile, now = new Date()): Promise<Result<{ id: string; version: number }>> {
  const client = await getClientFor(ctx, clientId);
  if (!client) return { ok: false, error: "That client was not found" };
  const month = parseMonth(monthText);
  if (!month) return { ok: false, error: "Choose the month" };
  if (month.getTime() > addDaysUtc(istToday(now), 31).getTime()) return { ok: false, error: "That month is too far ahead" };
  const period = isoDate(month).slice(0, 7);
  const existing = await db.vaultDoc.findFirst({ where: { consultancyId: ctx.consultancyId, clientId, employeeId: null, category: "ATTENDANCE", period, deletedAt: null }, select: { id: true } });
  if (existing) {
    const v = await addVersion(db, ctx, existing.id, file, `Uploaded for ${period}`);
    return v.ok ? { ok: true, id: existing.id, version: v.version } : v;
  }
  const doc = await storeNewDoc(db, { consultancyId: ctx.consultancyId, clientId, employeeId: null, category: "ATTENDANCE", title: `Attendance ${period}: ${client.name}`, period, createdById: ctx.userId, file });
  return doc.ok ? { ok: true, id: doc.id, version: 1 } : doc;
}
