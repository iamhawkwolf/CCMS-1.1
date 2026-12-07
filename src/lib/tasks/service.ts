// Tasks, database side (T19). Every query starts from taskWhere(), which carries the client scope: admins see all
// clients, consultants only the ones they are assigned to. Client users never reach any of this.
import type { Prisma, PrismaClient } from "@prisma/client";
import { clientScope, getClientFor, type Ctx } from "@/lib/auth/context";
import { isFilingKind } from "@/lib/compliance/rules";
import { parseDateInput } from "@/lib/hr/dates";
import { queueSafely } from "@/lib/notify";
import { getStore, type FileStore } from "@/lib/storage";
import { formatDate, istToday } from "@/lib/time";
import { FILE_TYPES_HELP, MAX_FILE_BYTES, detectFile, safeFileName } from "@/lib/vault/rules";
import {
  LINK_LABEL, MAX_CHECKLIST, MAX_COMMENT, MAX_SUBTASKS, MAX_TITLE, anchorDayFor, completionBlockers, expandTemplate, findMentions, isKind, isLinkType, isRecurrence, isStatus,
  linkHref, nextDueDate, parseChecklistLines, parseSubtaskLines, type AttachmentKind,
} from "./rules";

type Db = PrismaClient;
export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
export interface UploadedFile { name: string; bytes: Uint8Array }

export const MAX_ATTACHMENTS = 30;

/** Tasks of clients this person may see. */
export const taskWhere = (ctx: Ctx, extra: Prisma.TaskWhereInput = {}): Prisma.TaskWhereInput => ({ consultancyId: ctx.consultancyId, client: clientScope(ctx), ...extra });

export async function taskFor(db: Db, ctx: Ctx, id: string) {
  return db.task.findFirst({
    where: taskWhere(ctx, { id }),
    include: {
      client: { select: { id: true, name: true, state: true } },
      assignee: { select: { id: true, name: true } },
      parent: { select: { id: true, title: true } },
      children: { orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }], include: { assignee: { select: { id: true, name: true } } } },
      checklist: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }] },
      attachments: { orderBy: { createdAt: "desc" } },
      comments: { orderBy: { createdAt: "asc" } },
    },
  });
}

/** Staff who can take a client's tasks: active, not a client user, and either an admin or assigned to that client. */
export async function assignableUsers(db: Db, consultancyId: string, clientId: string) {
  return db.user.findMany({
    where: { consultancyId, active: true, role: { not: "CLIENT_USER" }, OR: [{ role: "ADMIN" }, { assignments: { some: { clientId } } }] },
    select: { id: true, name: true, phone: true, role: true },
    orderBy: { name: "asc" },
  });
}

const trim = (s: string) => s.replace(/\s+/g, " ").trim();

// ---- links to other records ---------------------------------------------------------------------------------------

/** Checks that the record exists, belongs to the same client and the same consultancy, and returns its name for display. */
export async function resolveLink(db: Db, consultancyId: string, clientId: string, type: string, id: string): Promise<Result<{ label: string }>> {
  if (!isLinkType(type)) return { ok: false, error: "Pick what the task is linked to" };
  if (type === "INVOICE") {
    const r = await db.invoice.findFirst({ where: { id, consultancyId, clientId }, select: { number: true } });
    return r ? { ok: true, label: r.number } : { ok: false, error: "That invoice was not found for this client" };
  }
  if (type === "EMPLOYEE") {
    const r = await db.employee.findFirst({ where: { id, clientId }, select: { name: true } });
    return r ? { ok: true, label: r.name } : { ok: false, error: "That employee was not found for this client" };
  }
  const r = await db.requisition.findFirst({ where: { id, consultancyId, clientId }, select: { title: true } });
  return r ? { ok: true, label: r.title } : { ok: false, error: "That requisition was not found for this client" };
}

/** Display names for many tasks' links at once: key "TYPE:id". Missing records (deleted, or not on this side of a merge) are left out. */
export async function linkLabels(db: Db, items: ReadonlyArray<{ linkedType: string | null; linkedId: string | null }>): Promise<Map<string, string>> {
  const ids = (t: string) => [...new Set(items.filter((i) => i.linkedType === t && i.linkedId).map((i) => i.linkedId!))];
  const [inv, emp, req] = await Promise.all([
    ids("INVOICE").length ? db.invoice.findMany({ where: { id: { in: ids("INVOICE") } }, select: { id: true, number: true } }) : [],
    ids("EMPLOYEE").length ? db.employee.findMany({ where: { id: { in: ids("EMPLOYEE") } }, select: { id: true, name: true } }) : [],
    ids("REQUISITION").length ? db.requisition.findMany({ where: { id: { in: ids("REQUISITION") } }, select: { id: true, title: true } }) : [],
  ]);
  const out = new Map<string, string>();
  for (const r of inv) out.set(`INVOICE:${r.id}`, r.number);
  for (const r of emp) out.set(`EMPLOYEE:${r.id}`, r.name);
  for (const r of req) out.set(`REQUISITION:${r.id}`, r.title);
  return out;
}

export const linkText = (type: string | null, id: string | null, labels: Map<string, string>): { text: string; href: string | null } | null => {
  if (!type || !id || !isLinkType(type)) return null;
  const name = labels.get(`${type}:${id}`);
  return name ? { text: `${LINK_LABEL[type]}: ${name}`, href: linkHref(type, id) } : null;
};

// ---- creating and editing -----------------------------------------------------------------------------------------

export interface TaskInput {
  clientId: string; title: string; description?: string; dueDate: string; assigneeId?: string; recurrence?: string; linkedType?: string; linkedId?: string; budgetHours?: string; parentId?: string | null; templateId?: string | null;
}

function parseBudget(raw: string | undefined): Result<{ minutes: number | null }> {
  const v = (raw ?? "").trim();
  if (!v) return { ok: true, minutes: null };
  const h = Number(v);
  if (!Number.isFinite(h) || h <= 0 || h > 10_000) return { ok: false, error: "Budget hours should be a number such as 6 or 2.5" };
  return { ok: true, minutes: Math.round(h * 60) };
}

async function notifyAssigned(db: Db, ctx: Ctx, task: { id: string; title: string; clientId: string; dueDate: Date }, assigneeId: string | null): Promise<void> {
  if (!assigneeId || assigneeId === ctx.userId) return;
  const [u, client] = await Promise.all([db.user.findUnique({ where: { id: assigneeId }, select: { id: true } }), db.client.findUnique({ where: { id: task.clientId }, select: { name: true } })]);
  if (!u) return;
  await queueSafely({ consultancyId: ctx.consultancyId, plan: ctx.plan, clientId: task.clientId, channel: "IN_APP", to: assigneeId, template: "task_assigned", payload: { title: task.title, client: client?.name ?? "", dueDate: formatDate(task.dueDate), by: ctx.name, href: `/app/tasks/${task.id}` } });
}

export async function createTask(db: Db, ctx: Ctx, i: TaskInput): Promise<Result<{ id: string }>> {
  const client = await getClientFor(ctx, i.clientId);
  if (!client) return { ok: false, error: "That client was not found" };
  const title = trim(i.title);
  if (title.length < 2) return { ok: false, error: "Give the task a title" };
  if (title.length > MAX_TITLE) return { ok: false, error: `The title is too long (${MAX_TITLE} characters at most)` };
  const due = parseDateInput(i.dueDate);
  if (!due || due === "invalid") return { ok: false, error: "Enter the due date" };
  if (i.recurrence && !isRecurrence(i.recurrence)) return { ok: false, error: "Pick how often it repeats" };
  const budget = parseBudget(i.budgetHours);
  if (!budget.ok) return budget;

  let assigneeId: string | null = null;
  if (i.assigneeId) {
    const people = await assignableUsers(db, ctx.consultancyId, client.id);
    if (!people.some((p) => p.id === i.assigneeId)) return { ok: false, error: "That person cannot take this client's tasks. They need to be an admin or assigned to the client." };
    assigneeId = i.assigneeId;
  }
  let linkedType: string | null = null, linkedId: string | null = null;
  if (i.linkedType || i.linkedId) {
    const l = await resolveLink(db, ctx.consultancyId, client.id, i.linkedType ?? "", i.linkedId ?? "");
    if (!l.ok) return l;
    linkedType = i.linkedType!; linkedId = i.linkedId!;
  }
  if (i.parentId) {
    const parent = await db.task.findFirst({ where: taskWhere(ctx, { id: i.parentId, clientId: client.id }), select: { id: true, parentId: true } });
    if (!parent) return { ok: false, error: "The main task was not found" };
    if (parent.parentId) return { ok: false, error: "A sub-task cannot have its own sub-tasks. Use a checklist instead." };
    if ((await db.task.count({ where: { parentId: parent.id } })) >= MAX_SUBTASKS) return { ok: false, error: `A task can have ${MAX_SUBTASKS} sub-tasks at most` };
  }
  const recurrence = i.recurrence || null;
  const task = await db.task.create({
    data: {
      consultancyId: ctx.consultancyId, clientId: client.id, title, description: trim(i.description ?? "") ? (i.description ?? "").trim().slice(0, 4000) : null, dueDate: due, assigneeId, recurrence: i.parentId ? null : recurrence,
      recurrenceDay: i.parentId ? null : anchorDayFor(due, recurrence), budgetMinutes: budget.minutes, linkedType, linkedId, parentId: i.parentId ?? null, templateId: i.templateId ?? null, createdById: ctx.userId,
    },
  });
  await notifyAssigned(db, ctx, task, assigneeId);
  return { ok: true, id: task.id };
}

export interface TaskEdit { title: string; description: string; dueDate: string; recurrence: string; budgetHours: string; linkedType: string; linkedId: string }

/** Edits the details. Filings made by the compliance calendar keep their title, due date and repeat: those come from the rules. */
export async function updateTask(db: Db, ctx: Ctx, id: string, i: TaskEdit): Promise<Result> {
  const t = await db.task.findFirst({ where: taskWhere(ctx, { id }) });
  if (!t) return { ok: false, error: "That task was not found" };
  const generated = !!t.complianceKind;
  const data: Prisma.TaskUncheckedUpdateInput = { description: trim(i.description) ? i.description.trim().slice(0, 4000) : null };
  const budget = parseBudget(i.budgetHours);
  if (!budget.ok) return budget;
  data.budgetMinutes = budget.minutes;
  if (!generated) {
    const title = trim(i.title);
    if (title.length < 2 || title.length > MAX_TITLE) return { ok: false, error: `Give the task a title of 2 to ${MAX_TITLE} characters` };
    const due = parseDateInput(i.dueDate);
    if (!due || due === "invalid") return { ok: false, error: "Enter the due date" };
    if (i.recurrence && !isRecurrence(i.recurrence)) return { ok: false, error: "Pick how often it repeats" };
    data.title = title;
    data.dueDate = due;
    if (due.getTime() !== t.dueDate.getTime()) data.escalatedAt = null; // a new date starts a fresh chase
    if (!t.parentId) { data.recurrence = i.recurrence || null; data.recurrenceDay = anchorDayFor(due, i.recurrence); }
  }
  if (i.linkedType || i.linkedId) {
    const l = await resolveLink(db, ctx.consultancyId, t.clientId, i.linkedType, i.linkedId);
    if (!l.ok) return l;
    data.linkedType = i.linkedType; data.linkedId = i.linkedId;
  } else { data.linkedType = null; data.linkedId = null; }
  await db.task.update({ where: { id }, data });
  return { ok: true };
}

/** Marks a task done or moves it between columns. Finishing a repeating task creates the next one, exactly once. */
export interface DoneOptions { /** The day the filing was made, as typed ("2026-12-05"); defaults to today. Filings only. */ filedOn?: string; /** An admin finishing a filing that has no acknowledgement says why. */ overrideReason?: string }

export async function setStatus(db: Db, ctx: Ctx, id: string, status: string, opts: DoneOptions = {}): Promise<Result<{ nextId: string | null }>> {
  if (!isStatus(status)) return { ok: false, error: "Unknown status" };
  const t = await db.task.findFirst({ where: taskWhere(ctx, { id }), include: { children: { select: { id: true, title: true, status: true, dueDate: true, assigneeId: true } }, checklist: true } });
  if (!t) return { ok: false, error: "That task was not found" };
  if (status !== "DONE") {
    await db.task.update({ where: { id }, data: { status, completedAt: null } });
    return { ok: true, nextId: null };
  }
  if (t.status === "DONE") return { ok: true, nextId: null };
  // A filing is finished only with its acknowledgement attached (T20.5); an admin can finish it without, giving a reason.
  const filing = isFilingKind(t.complianceKind);
  const ackMissing = filing && (await db.taskAttachment.count({ where: { taskId: id, kind: "ACKNOWLEDGEMENT" } })) === 0;
  const others = completionBlockers({ openSubtasks: t.children.filter((c) => c.status !== "DONE").length, openChecklist: t.checklist.filter((c) => !c.done).length });
  const reason = (opts.overrideReason ?? "").replace(/\s+/g, " ").trim();
  const overridden = ackMissing && others.length === 0 && ctx.role === "ADMIN" && reason.length >= 5;
  const blockers = overridden ? others : completionBlockers({ openSubtasks: t.children.filter((c) => c.status !== "DONE").length, openChecklist: t.checklist.filter((c) => !c.done).length, ackMissing });
  if (blockers.length) return { ok: false, error: `Not done yet: ${blockers.join(", ")}.` };
  const now = new Date();
  let filedOn: Date | null = null;
  if (filing) {
    const today = istToday(now);
    const typed = opts.filedOn ? parseDateInput(opts.filedOn) : today;
    if (typed === "invalid" || !typed) return { ok: false, error: "Enter the day the filing was made" };
    if (typed.getTime() > today.getTime()) return { ok: false, error: "The filing date cannot be in the future" };
    filedOn = typed;
  }
  await db.task.update({ where: { id }, data: { status: "DONE", completedAt: now, filedOn } });
  if (overridden) await db.taskComment.create({ data: { taskId: id, authorId: ctx.userId, body: `Marked filed without an acknowledgement: ${reason}`.slice(0, 2000), mentions: [] } });
  const nextId = await spawnNext(db, t, t.children, t.checklist.map((c) => c.text));
  return { ok: true, nextId };
}

/** The next copy of a repeating task. Its sourceKey is built from this task's id, so finishing it twice cannot make two. */
export async function spawnNext(db: Db, t: { id: string; consultancyId: string; clientId: string; title: string; description: string | null; dueDate: Date; recurrence: string | null; recurrenceDay: number | null; assigneeId: string | null; budgetMinutes: number | null; linkedType: string | null; linkedId: string | null; templateId: string | null; createdById: string | null; parentId: string | null; complianceKind: string | null },
  children: ReadonlyArray<{ title: string; dueDate: Date; assigneeId: string | null }>, checklist: readonly string[]): Promise<string | null> {
  if (t.complianceKind || t.parentId) return null;
  const due = nextDueDate(t.dueDate, t.recurrence, t.recurrenceDay);
  if (!due) return null;
  const sourceKey = `rec:${t.id}`;
  if (await db.task.findUnique({ where: { sourceKey }, select: { id: true } })) return null;
  const shift = due.getTime() - t.dueDate.getTime();
  const next = await db.task.create({
    data: {
      consultancyId: t.consultancyId, clientId: t.clientId, title: t.title, description: t.description, dueDate: due, assigneeId: t.assigneeId, recurrence: t.recurrence, recurrenceDay: t.recurrenceDay,
      budgetMinutes: t.budgetMinutes, linkedType: t.linkedType, linkedId: t.linkedId, templateId: t.templateId, createdById: t.createdById, sourceKey,
      checklist: { create: checklist.map((text, n) => ({ text, sortOrder: n })) },
      children: { create: children.map((c) => ({ consultancyId: t.consultancyId, clientId: t.clientId, title: c.title, dueDate: new Date(c.dueDate.getTime() + shift), assigneeId: c.assigneeId })) },
    },
  });
  return next.id;
}

export async function deleteTask(db: Db, ctx: Ctx, id: string, store: FileStore = getStore()): Promise<Result> {
  const t = await db.task.findFirst({ where: taskWhere(ctx, { id }), include: { attachments: true, children: { include: { attachments: true } } } });
  if (!t) return { ok: false, error: "That task was not found" };
  if (t.complianceKind) return { ok: false, error: "Filings from the compliance calendar cannot be deleted. Mark them done, or switch the registration off on the client." };
  const keys = [...t.attachments, ...t.children.flatMap((c) => c.attachments)].map((a) => a.fileKey);
  await db.task.delete({ where: { id } });
  for (const k of keys) await store.delete(k).catch(() => undefined);
  return { ok: true };
}

// ---- reassigning --------------------------------------------------------------------------------------------------

export async function reassign(db: Db, ctx: Ctx, id: string, assigneeId: string | null): Promise<Result> {
  const t = await db.task.findFirst({ where: taskWhere(ctx, { id }) });
  if (!t) return { ok: false, error: "That task was not found" };
  if (assigneeId) {
    const people = await assignableUsers(db, ctx.consultancyId, t.clientId);
    if (!people.some((p) => p.id === assigneeId)) return { ok: false, error: "That person cannot take this client's tasks. They need to be an admin or assigned to the client." };
  }
  if (t.assigneeId === assigneeId) return { ok: true };
  await db.task.update({ where: { id }, data: { assigneeId, escalatedAt: null } });
  await notifyAssigned(db, ctx, t, assigneeId);
  return { ok: true };
}

/** Moves many tasks to one person. Tasks of a client the new owner cannot work on are left alone and counted. */
export async function bulkReassign(db: Db, ctx: Ctx, ids: readonly string[], assigneeId: string | null): Promise<Result<{ moved: number; skipped: number }>> {
  const unique = [...new Set(ids)].slice(0, 200);
  if (unique.length === 0) return { ok: false, error: "Tick at least one task" };
  const tasks = await db.task.findMany({ where: taskWhere(ctx, { id: { in: unique } }) });
  let allowed = new Set<string>();
  if (assigneeId) {
    const u = await db.user.findFirst({ where: { id: assigneeId, consultancyId: ctx.consultancyId, active: true, role: { not: "CLIENT_USER" } }, select: { role: true, assignments: { select: { clientId: true } } } });
    if (!u) return { ok: false, error: "That person was not found" };
    allowed = u.role === "ADMIN" ? new Set(tasks.map((t) => t.clientId)) : new Set(u.assignments.map((a) => a.clientId));
  }
  const movable = tasks.filter((t) => (assigneeId ? allowed.has(t.clientId) : true) && t.assigneeId !== assigneeId);
  if (movable.length) await db.task.updateMany({ where: { id: { in: movable.map((t) => t.id) } }, data: { assigneeId, escalatedAt: null } });
  if (assigneeId && assigneeId !== ctx.userId && movable.length) {
    await queueSafely({ consultancyId: ctx.consultancyId, plan: ctx.plan, channel: "IN_APP", to: assigneeId, template: "hr_reminder", payload: { title: `${movable.length} task${movable.length === 1 ? "" : "s"} moved to you`, body: `${ctx.name} reassigned them. Open Tasks to see them.`, href: "/app/tasks?who=me" } });
  }
  return { ok: true, moved: movable.length, skipped: unique.length - movable.length };
}

// ---- comments -----------------------------------------------------------------------------------------------------

export async function addComment(db: Db, ctx: Ctx, taskId: string, bodyRaw: string): Promise<Result<{ mentioned: number }>> {
  const t = await db.task.findFirst({ where: taskWhere(ctx, { id: taskId }), select: { id: true, title: true, clientId: true } });
  if (!t) return { ok: false, error: "That task was not found" };
  const body = bodyRaw.replace(/\r\n/g, "\n").trim();
  if (!body) return { ok: false, error: "Write a comment first" };
  if (body.length > MAX_COMMENT) return { ok: false, error: `The comment is too long (${MAX_COMMENT} characters at most)` };
  const people = await assignableUsers(db, ctx.consultancyId, t.clientId);
  const mentions = findMentions(body, people).filter((id) => id !== ctx.userId);
  await db.taskComment.create({ data: { taskId, authorId: ctx.userId, body, mentions } });
  for (const id of mentions) {
    await queueSafely({ consultancyId: ctx.consultancyId, plan: ctx.plan, clientId: t.clientId, channel: "IN_APP", to: id, template: "task_mention", payload: { by: ctx.name, title: t.title, snippet: body.slice(0, 140), href: `/app/tasks/${t.id}` } });
  }
  return { ok: true, mentioned: mentions.length };
}

// ---- attachments --------------------------------------------------------------------------------------------------

export async function addAttachment(db: Db, ctx: Ctx, taskId: string, kind: string, file: UploadedFile, store: FileStore = getStore()): Promise<Result<{ id: string }>> {
  const t = await db.task.findFirst({ where: taskWhere(ctx, { id: taskId }), select: { id: true } });
  if (!t) return { ok: false, error: "That task was not found" };
  if (!isKind(kind)) return { ok: false, error: "Say what kind of file it is" };
  if (file.bytes.length === 0) return { ok: false, error: "Choose a file" };
  if (file.bytes.length > MAX_FILE_BYTES) return { ok: false, error: "That file is over 4 MB. Compress it or split it." };
  const type = detectFile(file.name, file.bytes);
  if (!type) return { ok: false, error: `That file type is not accepted. Use ${FILE_TYPES_HELP}.` };
  if ((await db.taskAttachment.count({ where: { taskId } })) >= MAX_ATTACHMENTS) return { ok: false, error: `A task can hold ${MAX_ATTACHMENTS} files at most` };
  const id = crypto.randomUUID().replace(/-/g, "");
  const key = `tasks/${ctx.consultancyId}/${taskId}/${id}.${type.ext}`;
  await store.put(key, Buffer.from(file.bytes), type.contentType);
  try {
    await db.taskAttachment.create({ data: { id, taskId, kind: kind as AttachmentKind, fileKey: key, fileName: safeFileName(file.name, type.ext), contentType: type.contentType, size: file.bytes.length, uploadedById: ctx.userId } });
  } catch (e) {
    await store.delete(key).catch(() => undefined);
    throw e;
  }
  return { ok: true, id };
}

export async function attachmentFile(db: Db, ctx: Ctx, taskId: string, attId: string, store: FileStore = getStore()) {
  const a = await db.taskAttachment.findFirst({ where: { id: attId, taskId, task: taskWhere(ctx) } });
  if (!a) return null;
  const bytes = await store.get(a.fileKey);
  return bytes ? { bytes, name: a.fileName, contentType: a.contentType, inline: detectFile(a.fileName, new Uint8Array(bytes))?.inline ?? false } : null;
}

export async function removeAttachment(db: Db, ctx: Ctx, taskId: string, attId: string, store: FileStore = getStore()): Promise<Result> {
  const a = await db.taskAttachment.findFirst({ where: { id: attId, taskId, task: taskWhere(ctx) } });
  if (!a) return { ok: false, error: "That file was not found" };
  await db.taskAttachment.delete({ where: { id: a.id } });
  await store.delete(a.fileKey).catch(() => undefined);
  return { ok: true };
}

// ---- checklist ----------------------------------------------------------------------------------------------------

export async function addChecklistItems(db: Db, ctx: Ctx, taskId: string, text: string): Promise<Result<{ added: number }>> {
  const t = await db.task.findFirst({ where: taskWhere(ctx, { id: taskId }), select: { id: true } });
  if (!t) return { ok: false, error: "That task was not found" };
  const lines = parseChecklistLines(text);
  if (lines.length === 0) return { ok: false, error: "Write at least one item" };
  const have = await db.taskChecklistItem.count({ where: { taskId } });
  if (have + lines.length > MAX_CHECKLIST) return { ok: false, error: `A checklist can hold ${MAX_CHECKLIST} items at most` };
  await db.taskChecklistItem.createMany({ data: lines.map((l, n) => ({ taskId, text: l, sortOrder: have + n })) });
  return { ok: true, added: lines.length };
}

export async function toggleChecklistItem(db: Db, ctx: Ctx, taskId: string, itemId: string): Promise<Result> {
  const item = await db.taskChecklistItem.findFirst({ where: { id: itemId, taskId, task: taskWhere(ctx) } });
  if (!item) return { ok: false, error: "That item was not found" };
  await db.taskChecklistItem.update({ where: { id: itemId }, data: { done: !item.done, doneAt: item.done ? null : new Date() } });
  return { ok: true };
}

export async function removeChecklistItem(db: Db, ctx: Ctx, taskId: string, itemId: string): Promise<Result> {
  const item = await db.taskChecklistItem.findFirst({ where: { id: itemId, taskId, task: taskWhere(ctx) } });
  if (!item) return { ok: false, error: "That item was not found" };
  await db.taskChecklistItem.delete({ where: { id: itemId } });
  return { ok: true };
}

// ---- templates ----------------------------------------------------------------------------------------------------

export interface TemplateInput { clientId: string; name: string; title: string; description: string; dueInDays: string; recurrence: string; checklist: string; subtasks: string }

export async function saveTemplate(db: Db, ctx: Ctx, i: TemplateInput, id?: string): Promise<Result<{ id: string }>> {
  const client = await getClientFor(ctx, i.clientId);
  if (!client) return { ok: false, error: "That client was not found" };
  const name = trim(i.name), title = trim(i.title);
  if (name.length < 2 || name.length > 80) return { ok: false, error: "Give the template a name of 2 to 80 characters" };
  if (title.length < 2 || title.length > MAX_TITLE) return { ok: false, error: `Give the task a title of 2 to ${MAX_TITLE} characters` };
  const days = Number(i.dueInDays || 7);
  if (!Number.isInteger(days) || days < 0 || days > 365) return { ok: false, error: "Days to finish should be a whole number from 0 to 365" };
  if (i.recurrence && !isRecurrence(i.recurrence)) return { ok: false, error: "Pick how often it repeats" };
  const data = { name, title, description: trim(i.description) ? i.description.trim().slice(0, 4000) : null, dueInDays: days, recurrence: i.recurrence || null, checklist: parseChecklistLines(i.checklist), subtasks: parseSubtaskLines(i.subtasks, days) };
  if (id) {
    const own = await db.taskTemplate.findFirst({ where: { id, consultancyId: ctx.consultancyId, client: clientScope(ctx) }, select: { id: true } });
    if (!own) return { ok: false, error: "That template was not found" };
    await db.taskTemplate.update({ where: { id }, data });
    return { ok: true, id };
  }
  const t = await db.taskTemplate.create({ data: { ...data, consultancyId: ctx.consultancyId, clientId: client.id, createdById: ctx.userId } });
  return { ok: true, id: t.id };
}

export async function deleteTemplate(db: Db, ctx: Ctx, id: string): Promise<Result> {
  const own = await db.taskTemplate.findFirst({ where: { id, consultancyId: ctx.consultancyId, client: clientScope(ctx) }, select: { id: true } });
  if (!own) return { ok: false, error: "That template was not found" };
  await db.taskTemplate.delete({ where: { id } });
  return { ok: true };
}

/** Makes the task, its checklist and its sub-tasks from a template, starting today (or the given day). */
export async function applyTemplate(db: Db, ctx: Ctx, templateId: string, opts: { start?: Date; assigneeId?: string | null } = {}): Promise<Result<{ id: string }>> {
  const t = await db.taskTemplate.findFirst({ where: { id: templateId, consultancyId: ctx.consultancyId, client: clientScope(ctx) } });
  if (!t) return { ok: false, error: "That template was not found" };
  const x = expandTemplate(t, opts.start ?? new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate())));
  let assigneeId: string | null = opts.assigneeId ?? null;
  if (assigneeId) {
    const people = await assignableUsers(db, ctx.consultancyId, t.clientId);
    if (!people.some((p) => p.id === assigneeId)) return { ok: false, error: "That person cannot take this client's tasks" };
  }
  const task = await db.task.create({
    data: {
      consultancyId: ctx.consultancyId, clientId: t.clientId, title: x.title, description: x.description, dueDate: x.dueDate, recurrence: x.recurrence, recurrenceDay: anchorDayFor(x.dueDate, x.recurrence), assigneeId, templateId: t.id, createdById: ctx.userId,
      checklist: { create: x.checklist.map((text, n) => ({ text, sortOrder: n })) },
      children: { create: x.subtasks.map((s) => ({ consultancyId: ctx.consultancyId, clientId: t.clientId, title: s.title, dueDate: s.dueDate, assigneeId })) },
    },
  });
  await notifyAssigned(db, ctx, task, assigneeId);
  return { ok: true, id: task.id };
}
