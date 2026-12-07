// Time tracking, database side (T21). Everything starts from the task, so the client scope carries through: a consultant only
// tracks (and sees) time on clients they are assigned to; admins see all.
import type { Prisma, PrismaClient } from "@prisma/client";
import { getClientFor, type Ctx } from "@/lib/auth/context";
import { parseDateInput } from "@/lib/hr/dates";
import { istDateKey, istToday } from "@/lib/time";
import { taskWhere, type Result } from "@/lib/tasks/service";
import {
  MAX_NOTE, budgetStatus, budgetWords, canChangeEntry, monthRange, parseBudget, parseDuration, timerResult, validateEdit, type BudgetStatus, type EntryLite, type ReportEntry,
} from "./rules";

type Db = PrismaClient;
const HOUR_MS = 3_600_000;
const IST_MS = 330 * 60_000;
const clean = (s: string, max: number): string | null => { const t = s.replace(/\s+/g, " ").trim().slice(0, max); return t || null; };

const entryInclude = { task: { select: { id: true, title: true, status: true, clientId: true, client: { select: { id: true, name: true } } } }, user: { select: { id: true, name: true } } } satisfies Prisma.TimeEntryInclude;

/** The timer this person has running, if any. */
export async function runningEntry(db: Db, ctx: Ctx) {
  return db.timeEntry.findFirst({ where: { userId: ctx.userId, endedAt: null, task: taskWhere(ctx) }, include: entryInclude, orderBy: { startedAt: "desc" } });
}

/** Where tracked time stands against the task's and the client's budgets, as short lines for staff. Empty when nothing is near a limit. */
export async function budgetWarnings(db: Db, ctx: Ctx, taskId: string, now: Date): Promise<string[]> {
  const task = await db.task.findFirst({ where: taskWhere(ctx, { id: taskId }), select: { title: true, budgetMinutes: true, clientId: true, client: { select: { name: true, timeBudgetMinutes: true } } } });
  if (!task) return [];
  const out: string[] = [];
  if (task.budgetMinutes) {
    const used = (await db.timeEntry.aggregate({ where: { taskId }, _sum: { minutes: true } }))._sum.minutes ?? 0;
    const s = budgetStatus(used, task.budgetMinutes);
    if (s && s.level !== "ok") out.push(budgetWords(s, task.title));
  }
  if (task.client.timeBudgetMinutes) {
    const s = await clientMonthStatus(db, ctx, task.clientId, task.client.timeBudgetMinutes, now);
    if (s && s.level !== "ok") out.push(budgetWords(s, `${task.client.name} this month`));
  }
  return out;
}

/** This month's tracked time for a client (all of it, billable or not) against its monthly budget. */
export async function clientMonthStatus(db: Db, ctx: Ctx, clientId: string, budget: number | null, now: Date): Promise<BudgetStatus | null> {
  if (!budget) return null;
  const first = new Date(`${istDateKey(now).slice(0, 7)}-01T00:00:00.000Z`);
  const r = monthRange(first);
  const used = (await db.timeEntry.aggregate({ where: { task: taskWhere(ctx, { clientId }), startedAt: { gte: r.from, lt: r.to } }, _sum: { minutes: true } }))._sum.minutes ?? 0;
  return budgetStatus(used, budget);
}

async function stopRunning(db: Db, userId: string, now: Date): Promise<{ id: string; minutes: number; capped: boolean; taskId: string } | null> {
  const running = await db.timeEntry.findFirst({ where: { userId, endedAt: null }, orderBy: { startedAt: "desc" } });
  if (!running) return null;
  const { minutes, capped } = timerResult(running.startedAt, now);
  await db.timeEntry.update({
    where: { id: running.id },
    data: { endedAt: capped ? new Date(running.startedAt.getTime() + minutes * 60_000) : now, minutes, note: capped ? [running.note, "Capped at 12 hours: the timer was left running. Edit it if that is wrong."].filter(Boolean).join(" ") : running.note },
  });
  return { id: running.id, minutes, capped, taskId: running.taskId };
}

/** Starts a timer on a task. A timer already running (on another task) is stopped first: one at a time. */
export async function startTimer(db: Db, ctx: Ctx, taskId: string, now: Date = new Date()): Promise<Result<{ id: string; stoppedMinutes?: number }>> {
  const task = await db.task.findFirst({ where: taskWhere(ctx, { id: taskId }), select: { id: true, billable: true } });
  if (!task) return { ok: false, error: "Task not found" };
  const current = await db.timeEntry.findFirst({ where: { userId: ctx.userId, endedAt: null, taskId }, select: { id: true } });
  if (current) return { ok: true, id: current.id }; // already running on this task
  const stopped = await stopRunning(db, ctx.userId, now);
  const e = await db.timeEntry.create({ data: { taskId, userId: ctx.userId, startedAt: now, billable: task.billable, source: "TIMER" } });
  return { ok: true, id: e.id, ...(stopped ? { stoppedMinutes: stopped.minutes } : {}) };
}

/** Stops the running timer and records the time. Returns any budget warnings the new total causes. */
export async function stopTimer(db: Db, ctx: Ctx, now: Date = new Date()): Promise<Result<{ minutes: number; capped: boolean; taskId: string; warnings: string[] }>> {
  const running = await runningEntry(db, ctx);
  if (!running) return { ok: false, error: "No timer is running" };
  const s = await stopRunning(db, ctx.userId, now);
  if (!s) return { ok: false, error: "No timer is running" };
  return { ok: true, minutes: s.minutes, capped: s.capped, taskId: s.taskId, warnings: await budgetWarnings(db, ctx, s.taskId, now) };
}

export interface ManualInput { taskId: string; day: string; duration: string; billable: boolean; note: string }

/** Time worked earlier, typed in. The day cannot be in the future. Recorded as starting at 9 am India time that day. */
export async function addManual(db: Db, ctx: Ctx, i: ManualInput, now: Date = new Date()): Promise<Result<{ id: string; warnings: string[] }>> {
  const task = await db.task.findFirst({ where: taskWhere(ctx, { id: i.taskId }), select: { id: true } });
  if (!task) return { ok: false, error: "Task not found" };
  const minutes = parseDuration(i.duration);
  if (minutes === null) return { ok: false, error: "Enter the time like 1h 30m, 1:30 or 1.5 (hours)" };
  const day = parseDateInput(i.day);
  if (!day || day === "invalid") return { ok: false, error: "Pick the day the work was done" };
  if (day.getTime() > istToday(now).getTime()) return { ok: false, error: "That day has not happened yet" };
  if (i.note.length > MAX_NOTE) return { ok: false, error: `Keep the note under ${MAX_NOTE} characters` };
  const startedAt = new Date(day.getTime() - IST_MS + 9 * HOUR_MS);
  const e = await db.timeEntry.create({ data: { taskId: i.taskId, userId: ctx.userId, startedAt, endedAt: new Date(startedAt.getTime() + minutes * 60_000), minutes, billable: i.billable, source: "MANUAL", note: clean(i.note, MAX_NOTE) } });
  return { ok: true, id: e.id, warnings: await budgetWarnings(db, ctx, i.taskId, now) };
}

async function entryFor(db: Db, ctx: Ctx, id: string) {
  return db.timeEntry.findFirst({ where: { id, task: taskWhere(ctx) }, include: { task: { select: { id: true } } } });
}

export interface EditInput { duration: string; day: string; billable: boolean; note: string; reason: string }

/** Changes an entry. A reason is required and kept with it; an entry already on an invoice is locked. */
export async function editEntry(db: Db, ctx: Ctx, id: string, i: EditInput, now: Date = new Date()): Promise<Result<{ taskId: string; before: number; after: number; warnings: string[] }>> {
  const e = await entryFor(db, ctx, id);
  if (!e) return { ok: false, error: "Time entry not found" };
  if (!canChangeEntry(ctx.role, e.userId, ctx.userId)) return { ok: false, error: "Only the person who logged this time, or an admin, can change it" };
  if (!e.endedAt) return { ok: false, error: "Stop the timer before editing it" };
  if (e.invoiceId) return { ok: false, error: "This time is already on an invoice and cannot be changed" };
  const minutes = parseDuration(i.duration);
  const bad = validateEdit({ minutes, reason: i.reason, note: i.note });
  if (bad) return { ok: false, error: bad };
  let startedAt = e.startedAt;
  if (i.day && i.day !== istDateKey(e.startedAt)) {
    const day = parseDateInput(i.day);
    if (!day || day === "invalid") return { ok: false, error: "Pick the day the work was done" };
    if (day.getTime() > istToday(now).getTime()) return { ok: false, error: "That day has not happened yet" };
    startedAt = new Date(day.getTime() - IST_MS + 9 * HOUR_MS);
  }
  await db.timeEntry.update({
    where: { id }, data: { startedAt, endedAt: new Date(startedAt.getTime() + minutes! * 60_000), minutes: minutes!, billable: i.billable, note: clean(i.note, MAX_NOTE), editedAt: now, editedById: ctx.userId, editReason: clean(i.reason, 200) },
  });
  return { ok: true, taskId: e.taskId, before: e.minutes, after: minutes!, warnings: await budgetWarnings(db, ctx, e.taskId, now) };
}

/** Removes an entry (a reason is required; the audit log keeps what was removed). */
export async function deleteEntry(db: Db, ctx: Ctx, id: string, reason: string): Promise<Result<{ taskId: string; minutes: number }>> {
  const e = await entryFor(db, ctx, id);
  if (!e) return { ok: false, error: "Time entry not found" };
  if (!canChangeEntry(ctx.role, e.userId, ctx.userId)) return { ok: false, error: "Only the person who logged this time, or an admin, can remove it" };
  if (e.invoiceId) return { ok: false, error: "This time is already on an invoice and cannot be removed" };
  if (reason.trim().length < 5) return { ok: false, error: "Say why the time is being removed (at least 5 characters)" };
  await db.timeEntry.delete({ where: { id } });
  return { ok: true, taskId: e.taskId, minutes: e.minutes };
}

/** Whether new time on this task is billable by default (staff can still flip each entry). */
export async function setTaskBillable(db: Db, ctx: Ctx, taskId: string, billable: boolean): Promise<Result> {
  const t = await db.task.findFirst({ where: taskWhere(ctx, { id: taskId }), select: { id: true } });
  if (!t) return { ok: false, error: "Task not found" };
  await db.task.update({ where: { id: taskId }, data: { billable } });
  return { ok: true };
}

/** A client's monthly hours budget (admin). Blank clears it. */
export async function setClientBudget(db: Db, ctx: Ctx, clientId: string, text: string): Promise<Result> {
  if (ctx.role !== "ADMIN") return { ok: false, error: "Only an admin can set a client's hours" };
  const client = await getClientFor(ctx, clientId);
  if (!client) return { ok: false, error: "Client not found" };
  const budget = parseBudget(text);
  if (budget === undefined) return { ok: false, error: "Enter the hours like 40 or 40h" };
  await db.client.update({ where: { id: clientId }, data: { timeBudgetMinutes: budget } });
  return { ok: true };
}

// ---- reading ------------------------------------------------------------------------------------------------------

export interface WeekEntry extends EntryLite { id: string; userId: string; note: string | null; source: string; editReason: string | null; invoiceId: string | null; endedAt: Date | null }

/** One person's finished entries between two instants, on tasks of clients this viewer can see. */
export async function entriesBetween(db: Db, ctx: Ctx, userId: string, from: Date, to: Date): Promise<WeekEntry[]> {
  const rows = await db.timeEntry.findMany({ where: { userId, endedAt: { not: null }, startedAt: { gte: from, lt: to }, task: taskWhere(ctx) }, include: entryInclude, orderBy: { startedAt: "asc" } });
  return rows.map((r) => ({ id: r.id, userId: r.userId, taskId: r.taskId, taskTitle: r.task.title, clientName: r.task.client.name, startedAt: r.startedAt, endedAt: r.endedAt, minutes: r.minutes, billable: r.billable, note: r.note, source: r.source, editReason: r.editReason, invoiceId: r.invoiceId }));
}

/** Everyone's finished time in a range for the client report, optionally for one client. */
export async function reportEntries(db: Db, ctx: Ctx, from: Date, to: Date, clientId?: string): Promise<ReportEntry[]> {
  const rows = await db.timeEntry.findMany({ where: { endedAt: { not: null }, startedAt: { gte: from, lt: to }, task: taskWhere(ctx, clientId ? { clientId } : {}) }, include: entryInclude });
  return rows.map((r) => ({ clientId: r.task.client.id, clientName: r.task.client.name, taskId: r.taskId, taskTitle: r.task.title, userName: r.user.name, minutes: r.minutes, billable: r.billable, invoiceId: r.invoiceId }));
}

/** Time per task for the task page: total, billable, and the entries (newest first). */
export async function taskTime(db: Db, ctx: Ctx, taskId: string) {
  const rows = await db.timeEntry.findMany({ where: { taskId, task: taskWhere(ctx) }, include: { user: { select: { id: true, name: true } } }, orderBy: { startedAt: "desc" }, take: 100 });
  const done = rows.filter((r) => r.endedAt);
  return { entries: rows, total: done.reduce((n, r) => n + r.minutes, 0), billable: done.filter((r) => r.billable).reduce((n, r) => n + r.minutes, 0) };
}
