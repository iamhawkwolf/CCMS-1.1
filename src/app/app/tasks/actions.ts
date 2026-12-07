"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireCan, requireStaff } from "@/lib/auth/context";
import { audit } from "@/lib/audit";
import type { FormState } from "@/components/action-form";
import {
  addAttachment, addChecklistItems, addComment, applyTemplate, bulkReassign, createTask, deleteTask, deleteTemplate, reassign, removeAttachment, removeChecklistItem, saveTemplate,
  setStatus, toggleChecklistItem, updateTask, type UploadedFile,
} from "@/lib/tasks/service";

const str = (f: FormData, k: string): string => (typeof f.get(k) === "string" ? String(f.get(k)) : "");

/** A task's link comes either as "INVOICE:abc" (the pick list on the task page) or as separate hidden fields (from a record's page). */
function linkOf(f: FormData): { linkedType: string; linkedId: string } {
  const pick = str(f, "link");
  if (pick.includes(":")) return { linkedType: pick.slice(0, pick.indexOf(":")), linkedId: pick.slice(pick.indexOf(":") + 1) };
  return { linkedType: str(f, "linkedType"), linkedId: str(f, "linkedId") };
}

const refresh = (id?: string) => {
  revalidatePath("/app/tasks");
  revalidatePath("/app", "layout");
  if (id) revalidatePath(`/app/tasks/${id}`);
};

/** Mark done from a list. When something blocks it (open sub-tasks, checklist) the person lands on the task to see what. */
export async function completeTask(taskId: string): Promise<void> {
  const ctx = await requireStaff();
  const res = await setStatus(db, ctx, taskId, "DONE");
  if (!res.ok) redirect(`/app/tasks/${taskId}?error=${encodeURIComponent(res.error)}`);
  await audit(ctx.consultancyId, ctx.userId, "task.complete", "Task", taskId, res.nextId ? { next: res.nextId } : undefined);
  refresh(taskId);
}

/** Mark a filing as filed: the day it was made, and (admin only) a reason when there is no acknowledgement. */
export async function markFiledAction(taskId: string, form: FormData): Promise<void> {
  const ctx = await requireStaff();
  const res = await setStatus(db, ctx, taskId, "DONE", { filedOn: str(form, "filedOn") || undefined, overrideReason: str(form, "overrideReason") });
  if (!res.ok) redirect(`/app/tasks/${taskId}?error=${encodeURIComponent(res.error)}`);
  await audit(ctx.consultancyId, ctx.userId, "task.complete", "Task", taskId, { filedOn: str(form, "filedOn") || null, override: !!str(form, "overrideReason").trim() });
  refresh(taskId);
}

/** Moves a task to another column of the board (or back). */
export async function moveTask(taskId: string, status: string): Promise<void> {
  const ctx = await requireStaff();
  const res = await setStatus(db, ctx, taskId, status);
  if (!res.ok) redirect(`/app/tasks/${taskId}?error=${encodeURIComponent(res.error)}`);
  await audit(ctx.consultancyId, ctx.userId, status === "DONE" ? "task.complete" : "task.move", "Task", taskId, { status });
  refresh(taskId);
}

export async function createTaskAction(_: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireStaff();
  const res = await createTask(db, ctx, {
    clientId: str(form, "clientId"), title: str(form, "title"), description: str(form, "description"), dueDate: str(form, "dueDate"), assigneeId: str(form, "assigneeId"), recurrence: str(form, "recurrence"),
    ...linkOf(form), budgetHours: str(form, "budgetHours"),
  });
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "task.create", "Task", res.id);
  refresh();
  redirect(`/app/tasks/${res.id}`);
}

export async function updateTaskAction(taskId: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireStaff();
  const res = await updateTask(db, ctx, taskId, { title: str(form, "title"), description: str(form, "description"), dueDate: str(form, "dueDate"), recurrence: str(form, "recurrence"), budgetHours: str(form, "budgetHours"), ...linkOf(form) });
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "task.update", "Task", taskId);
  refresh(taskId);
  return { ok: "Saved." };
}

export async function deleteTaskAction(taskId: string): Promise<void> {
  const ctx = await requireStaff();
  const res = await deleteTask(db, ctx, taskId);
  if (!res.ok) redirect(`/app/tasks/${taskId}?error=${encodeURIComponent(res.error)}`);
  await audit(ctx.consultancyId, ctx.userId, "task.delete", "Task", taskId);
  refresh();
  redirect("/app/tasks");
}

export async function reassignAction(taskId: string, form: FormData): Promise<void> {
  const ctx = await requireStaff();
  const res = await reassign(db, ctx, taskId, str(form, "assigneeId") || null);
  if (!res.ok) redirect(`/app/tasks/${taskId}?error=${encodeURIComponent(res.error)}`);
  await audit(ctx.consultancyId, ctx.userId, "task.reassign", "Task", taskId, { to: str(form, "assigneeId") || null });
  refresh(taskId);
}

/** Admin only: many tasks to one person from the list. Redirects back with the result. */
export async function bulkReassignAction(form: FormData): Promise<void> {
  const ctx = await requireCan("tasks.bulk");
  const ids = form.getAll("id").map(String);
  const to = str(form, "assigneeId") || null;
  const res = await bulkReassign(db, ctx, ids, to);
  const back = str(form, "back").startsWith("/app/tasks") ? str(form, "back") : "/app/tasks";
  const sep = back.includes("?") ? "&" : "?";
  if (!res.ok) redirect(`${back}${sep}error=${encodeURIComponent(res.error)}`);
  await audit(ctx.consultancyId, ctx.userId, "task.bulk_reassign", "Task", undefined, { count: res.moved, to });
  refresh();
  redirect(`${back}${sep}notice=${encodeURIComponent(`${res.moved} task${res.moved === 1 ? "" : "s"} reassigned${res.skipped ? `. ${res.skipped} left as they were (already theirs, or the person is not on that client).` : "."}`)}`);
}

/** Anyone: the same status change for many ticked tasks (T26.3). Each task goes through the one-task rules, so a filing without its acknowledgement or a task with open sub-tasks is reported and left. */
export async function bulkStatusAction(form: FormData): Promise<void> {
  const ctx = await requireStaff();
  const ids = [...new Set(form.getAll("id").map(String))].slice(0, 200);
  const status = str(form, "status");
  const back = str(form, "back").startsWith("/app/tasks") ? str(form, "back") : "/app/tasks";
  const sep = back.includes("?") ? "&" : "?";
  if (ids.length === 0) redirect(`${back}${sep}error=${encodeURIComponent("Tick the tasks first")}`);
  let done = 0;
  const left: string[] = [];
  for (const id of ids) {
    const res = await setStatus(db, ctx, id, status);
    if (res.ok) { done++; await audit(ctx.consultancyId, ctx.userId, status === "DONE" ? "task.complete" : "task.move", "Task", id, { status, bulk: true }); }
    else left.push(res.error);
  }
  refresh();
  const label = status === "DONE" ? "marked done" : status === "IN_PROGRESS" ? "started" : "moved back to to-do";
  if (done === 0) redirect(`${back}${sep}error=${encodeURIComponent(left[0] ?? "Nothing was changed")}`);
  redirect(`${back}${sep}notice=${encodeURIComponent(`${done} task${done === 1 ? "" : "s"} ${label}.${left.length ? ` ${left.length} left as they were: ${left[0]}` : ""}`)}`);
}

// ---- comments, files, checklist, sub-tasks ----------------------------------------------------------------------

export async function commentAction(taskId: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireStaff();
  const res = await addComment(db, ctx, taskId, str(form, "body"));
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "task.comment", "Task", taskId, { mentioned: res.mentioned });
  refresh(taskId);
  return { ok: res.mentioned ? `Posted. ${res.mentioned} ${res.mentioned === 1 ? "person was" : "people were"} told.` : "Posted." };
}

async function fileOf(form: FormData): Promise<UploadedFile | null> {
  const f = form.get("file");
  if (!(f instanceof File) || f.size === 0) return null;
  return { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) };
}

export async function attachAction(taskId: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireStaff();
  const file = await fileOf(form);
  if (!file) return { error: "Choose a file" };
  const res = await addAttachment(db, ctx, taskId, str(form, "kind"), file);
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "task.attach", "Task", taskId, { kind: str(form, "kind") });
  refresh(taskId);
  return { ok: "Attached." };
}

export async function removeAttachmentAction(taskId: string, attId: string): Promise<void> {
  const ctx = await requireStaff();
  const res = await removeAttachment(db, ctx, taskId, attId);
  if (res.ok) await audit(ctx.consultancyId, ctx.userId, "task.detach", "Task", taskId);
  refresh(taskId);
}

export async function addChecklistAction(taskId: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireStaff();
  const res = await addChecklistItems(db, ctx, taskId, str(form, "items"));
  if (!res.ok) return { error: res.error };
  refresh(taskId);
  return { ok: `Added ${res.added}.` };
}

export async function toggleChecklistAction(taskId: string, itemId: string): Promise<void> {
  const ctx = await requireStaff();
  await toggleChecklistItem(db, ctx, taskId, itemId);
  refresh(taskId);
}

export async function removeChecklistAction(taskId: string, itemId: string): Promise<void> {
  const ctx = await requireStaff();
  await removeChecklistItem(db, ctx, taskId, itemId);
  refresh(taskId);
}

export async function addSubtaskAction(taskId: string, clientId: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireStaff();
  const res = await createTask(db, ctx, { clientId, parentId: taskId, title: str(form, "title"), dueDate: str(form, "dueDate"), assigneeId: str(form, "assigneeId") });
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "task.create", "Task", res.id, { parent: taskId });
  refresh(taskId);
  return { ok: "Sub-task added." };
}

// ---- templates ----------------------------------------------------------------------------------------------------

export async function saveTemplateAction(templateId: string | null, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireStaff();
  const res = await saveTemplate(db, ctx, {
    clientId: str(form, "clientId"), name: str(form, "name"), title: str(form, "title"), description: str(form, "description"), dueInDays: str(form, "dueInDays"), recurrence: str(form, "recurrence"), checklist: str(form, "checklist"), subtasks: str(form, "subtasks"),
  }, templateId ?? undefined);
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, templateId ? "task.template_update" : "task.template_create", "TaskTemplate", res.id);
  revalidatePath("/app/tasks/templates");
  return { ok: "Template saved." };
}

export async function deleteTemplateAction(templateId: string): Promise<void> {
  const ctx = await requireStaff();
  const res = await deleteTemplate(db, ctx, templateId);
  if (res.ok) await audit(ctx.consultancyId, ctx.userId, "task.template_delete", "TaskTemplate", templateId);
  revalidatePath("/app/tasks/templates");
}

export async function applyTemplateAction(templateId: string, form: FormData): Promise<void> {
  const ctx = await requireStaff();
  const res = await applyTemplate(db, ctx, templateId, { assigneeId: str(form, "assigneeId") || null });
  if (!res.ok) redirect(`/app/tasks/templates?error=${encodeURIComponent(res.error)}`);
  await audit(ctx.consultancyId, ctx.userId, "task.template_apply", "Task", res.id, { templateId });
  refresh();
  redirect(`/app/tasks/${res.id}`);
}
