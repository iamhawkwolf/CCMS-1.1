// The small pure rules behind tasks (T19): statuses, repeats, @mentions, what blocks "done", workload and templates.
// Nothing here touches the database, so each rule is easy to test.
import { addMonthsUtc, daysBetween } from "@/lib/hr/dates";

export const STATUS_LABEL = { TODO: "To do", IN_PROGRESS: "In progress", DONE: "Done" } as const;
export type TaskStatusKey = keyof typeof STATUS_LABEL;
export const STATUSES = Object.keys(STATUS_LABEL) as TaskStatusKey[];
export const isStatus = (v: string): v is TaskStatusKey => Object.prototype.hasOwnProperty.call(STATUS_LABEL, v);

export const KIND_LABEL = { CHALLAN: "Challan", ACKNOWLEDGEMENT: "Acknowledgement", WORKING: "Working file", OTHER: "Other" } as const;
export type AttachmentKind = keyof typeof KIND_LABEL;
export const ATTACHMENT_KINDS = Object.keys(KIND_LABEL) as AttachmentKind[];
export const isKind = (v: string): v is AttachmentKind => Object.prototype.hasOwnProperty.call(KIND_LABEL, v);

export const MAX_TITLE = 160;
export const MAX_COMMENT = 2000;
export const MAX_CHECKLIST = 40;
export const MAX_SUBTASKS = 20;

// ---- repeating tasks ----------------------------------------------------------------------------------------------

export const RECURRENCE_LABEL = { WEEKLY: "Every week", MONTHLY: "Every month", QUARTERLY: "Every 3 months", HALF_YEARLY: "Every 6 months", YEARLY: "Every year" } as const;
export type Recurrence = keyof typeof RECURRENCE_LABEL;
export const RECURRENCES = Object.keys(RECURRENCE_LABEL) as Recurrence[];
export const isRecurrence = (v: string | null | undefined): v is Recurrence => !!v && Object.prototype.hasOwnProperty.call(RECURRENCE_LABEL, v);

const MONTHS: Record<Exclude<Recurrence, "WEEKLY">, number> = { MONTHLY: 1, QUARTERLY: 3, HALF_YEARLY: 6, YEARLY: 12 };

/**
 * The due date of the next copy of a repeating task. Monthly style repeats keep the anchor day (the 31st becomes the
 * last day of a short month and then returns to the 31st), so a task never drifts earlier over the year.
 */
export function nextDueDate(due: Date, recurrence: string | null | undefined, anchorDay?: number | null): Date | null {
  if (!isRecurrence(recurrence)) return null;
  if (recurrence === "WEEKLY") return new Date(due.getTime() + 7 * 86_400_000);
  const day = anchorDay && anchorDay >= 1 && anchorDay <= 31 ? anchorDay : due.getUTCDate();
  const first = addMonthsUtc(new Date(Date.UTC(due.getUTCFullYear(), due.getUTCMonth(), 1)), MONTHS[recurrence]);
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(day, last)));
}

/** The anchor day stored with a new repeating task: the day of the month it is first due. */
export const anchorDayFor = (due: Date, recurrence: string | null | undefined): number | null => (isRecurrence(recurrence) && recurrence !== "WEEKLY" ? due.getUTCDate() : null);

// ---- links to other records ---------------------------------------------------------------------------------------

export const LINK_LABEL = { REQUISITION: "Requisition", EMPLOYEE: "Employee", INVOICE: "Invoice" } as const;
export type LinkType = keyof typeof LINK_LABEL;
export const LINK_TYPES = Object.keys(LINK_LABEL) as LinkType[];
export const isLinkType = (v: string | null | undefined): v is LinkType => !!v && Object.prototype.hasOwnProperty.call(LINK_LABEL, v);

export function linkHref(type: string | null | undefined, id: string | null | undefined): string | null {
  if (!id || !isLinkType(type)) return null;
  return { REQUISITION: `/app/requisitions/${id}`, EMPLOYEE: `/app/employees/${id}`, INVOICE: `/app/invoices/${id}` }[type];
}

// ---- @mentions ----------------------------------------------------------------------------------------------------

export interface Mentionable { id: string; name: string }

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const tail = "(?![\\p{L}\\p{N}_])";

/**
 * Who a comment names. "@Meera Iyer" matches that person; "@Meera" matches when only one person has that first name.
 * Longer names are tried first so "@Meera Iyer" is never read as the first name of someone else.
 */
export function findMentions(body: string, people: readonly Mentionable[]): string[] {
  let text = body;
  const found = new Set<string>();
  const clean = people.map((p) => ({ ...p, name: p.name.replace(/\s+/g, " ").trim() })).filter((p) => p.name);
  for (const p of [...clean].sort((a, b) => b.name.length - a.name.length)) {
    const re = new RegExp(`(^|[^\\p{L}\\p{N}_])@${p.name.split(" ").map(escapeRe).join("\\s+")}${tail}`, "giu");
    if (re.test(text)) {
      found.add(p.id);
      text = text.replace(re, "$1 ");
    }
  }
  const firstCount = new Map<string, number>();
  for (const p of clean) firstCount.set(p.name.split(" ")[0]!.toLowerCase(), (firstCount.get(p.name.split(" ")[0]!.toLowerCase()) ?? 0) + 1);
  for (const p of clean) {
    const first = p.name.split(" ")[0]!;
    if (firstCount.get(first.toLowerCase()) !== 1) continue;
    if (new RegExp(`(^|[^\\p{L}\\p{N}_])@${escapeRe(first)}${tail}`, "iu").test(text)) found.add(p.id);
  }
  return [...found];
}

// ---- finishing a task ---------------------------------------------------------------------------------------------

export interface DoneCheck { openSubtasks: number; openChecklist: number; /** A filing with no acknowledgement attached (T20.5). */ ackMissing?: boolean }

/** Why a task cannot be marked done yet (empty = it can). */
export function completionBlockers(c: DoneCheck): string[] {
  const out: string[] = [];
  if (c.openSubtasks > 0) out.push(`${c.openSubtasks} sub-task${c.openSubtasks === 1 ? " is" : "s are"} not done yet`);
  if (c.openChecklist > 0) out.push(`${c.openChecklist} checklist item${c.openChecklist === 1 ? " is" : "s are"} not ticked yet`);
  if (c.ackMissing) out.push("the acknowledgement is not attached (add it under Files as Acknowledgement)");
  return out;
}

/** Overdue by at least a day, not done, and the admin has not been told yet. */
export const shouldEscalate = (days: number, done: boolean, escalatedAt: Date | null): boolean => !done && !escalatedAt && days <= -1;

// ---- workload -----------------------------------------------------------------------------------------------------

export interface WorkItem { assigneeId: string | null; status: string; dueDate: Date; budgetMinutes?: number | null }
export interface WorkRow { open: number; inProgress: number; overdue: number; dueThisWeek: number; budgetMinutes: number }

/** Open work per person (key "" = unassigned). Done tasks do not count. */
export function workloadBy(items: readonly WorkItem[], today: Date): Map<string, WorkRow> {
  const out = new Map<string, WorkRow>();
  for (const t of items) {
    if (t.status === "DONE") continue;
    const key = t.assigneeId ?? "";
    const row = out.get(key) ?? { open: 0, inProgress: 0, overdue: 0, dueThisWeek: 0, budgetMinutes: 0 };
    const days = daysBetween(today, t.dueDate);
    row.open++;
    if (t.status === "IN_PROGRESS") row.inProgress++;
    if (days < 0) row.overdue++;
    else if (days <= 7) row.dueThisWeek++;
    row.budgetMinutes += t.budgetMinutes ?? 0;
    out.set(key, row);
  }
  return out;
}

// ---- templates ----------------------------------------------------------------------------------------------------

export type SubtaskDef = { title: string; dueInDays: number };

/** One checklist item per line; blank lines are dropped. */
export function parseChecklistLines(text: string): string[] {
  return text.split(/\r?\n/).map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").replace(/\s+/g, " ").trim()).filter(Boolean).map((l) => l.slice(0, 200)).slice(0, MAX_CHECKLIST);
}

/** One sub-task per line, "Collect attendance | 3" = due 3 days after the template is applied (the number is optional). */
export function parseSubtaskLines(text: string, defaultDays = 0): SubtaskDef[] {
  const out: SubtaskDef[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const [title, days] = raw.split("|");
    const t = (title ?? "").replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").replace(/\s+/g, " ").trim();
    if (!t) continue;
    const n = days === undefined ? defaultDays : Number(days.trim());
    out.push({ title: t.slice(0, MAX_TITLE), dueInDays: Number.isInteger(n) && n >= 0 && n <= 365 ? n : defaultDays });
    if (out.length >= MAX_SUBTASKS) break;
  }
  return out;
}

export const subtaskLines = (defs: readonly SubtaskDef[]): string => defs.map((d) => `${d.title} | ${d.dueInDays}`).join("\n");

/** Reads the JSON stored on a template back into safe values. */
export function readChecklist(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, MAX_CHECKLIST) : [];
}
export function readSubtasks(v: unknown): SubtaskDef[] {
  if (!Array.isArray(v)) return [];
  const out: SubtaskDef[] = [];
  for (const x of v) {
    if (x && typeof x === "object" && typeof (x as { title?: unknown }).title === "string") {
      const d = Number((x as { dueInDays?: unknown }).dueInDays);
      out.push({ title: (x as { title: string }).title, dueInDays: Number.isInteger(d) && d >= 0 ? d : 0 });
    }
  }
  return out.slice(0, MAX_SUBTASKS);
}

export interface TemplateLike { title: string; description: string | null; dueInDays: number; recurrence: string | null; checklist: unknown; subtasks: unknown }

/** What applying a template on `start` creates. Sub-task due dates never fall after the main task. */
export function expandTemplate(t: TemplateLike, start: Date) {
  const day = (n: number) => new Date(start.getTime() + n * 86_400_000);
  const due = day(t.dueInDays);
  return {
    title: t.title,
    description: t.description,
    dueDate: due,
    recurrence: isRecurrence(t.recurrence) ? t.recurrence : null,
    checklist: readChecklist(t.checklist),
    subtasks: readSubtasks(t.subtasks).map((s) => ({ title: s.title, dueDate: new Date(Math.min(day(s.dueInDays).getTime(), due.getTime())) })),
  };
}
