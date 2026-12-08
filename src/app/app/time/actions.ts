"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth/context";
import { audit } from "@/lib/audit";
import { moduleOn } from "@/lib/hr/gate";
import type { FormState } from "@/components/action-form";
import { addManual, deleteEntry, editEntry, setClientBudget, setTaskBillable, startTimer, stopTimer } from "@/lib/timetrack/service";
import { formatMinutes } from "@/lib/timetrack/rules";

const str = (f: FormData, k: string): string => (typeof f.get(k) === "string" ? String(f.get(k)) : "");
const OFF = "Time tracking is switched off for this account";

const refresh = (taskId?: string) => {
  revalidatePath("/app/time");
  revalidatePath("/app/time/report");
  revalidatePath("/app", "layout");
  if (taskId) revalidatePath(`/app/tasks/${taskId}`);
};

/** Back to where the person pressed the button, as long as it is a screen of this app. */
const backTo = (path: string, fallback: string): string => (path.startsWith("/app") && !path.startsWith("//") ? path : fallback);

export async function startTimerAction(taskId: string, back: string, _form?: FormData): Promise<void> {
  const ctx = await requireStaff();
  if (!(await moduleOn(ctx, "time_tracking"))) redirect(`/app/time?error=${encodeURIComponent(OFF)}`);
  const res = await startTimer(db, ctx, taskId);
  if (!res.ok) redirect(`${backTo(back, "/app/time")}${back.includes("?") ? "&" : "?"}error=${encodeURIComponent(res.error)}`);
  await audit(ctx.consultancyId, ctx.userId, "time.start", "Task", taskId);
  refresh(taskId);
  redirect(backTo(back, "/app/time"));
}

/** The Start form on the timesheet: reads the chosen task and starts its timer. */
export async function pickAndStart(back: string, form: FormData): Promise<void> {
  await startTimerAction(str(form, "taskId"), back);
}

/** Stops the timer. When the new total is near or over a budget the person lands on the timesheet with the warning. */
export async function stopTimerAction(back: string, _form?: FormData): Promise<void> {
  const ctx = await requireStaff();
  const res = await stopTimer(db, ctx);
  if (!res.ok) redirect(backTo(back, "/app/time"));
  await audit(ctx.consultancyId, ctx.userId, "time.stop", "Task", res.taskId, { minutes: res.minutes, capped: res.capped });
  refresh(res.taskId);
  const notes = [...(res.capped ? ["The timer had been running for over 12 hours, so 12 hours were recorded. Edit the entry if that is wrong."] : []), ...res.warnings];
  if (notes.length) redirect(`/app/time?notice=${encodeURIComponent(notes.join("\n"))}`);
  redirect(backTo(back, "/app/time"));
}

export async function addManualAction(_: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireStaff();
  if (!(await moduleOn(ctx, "time_tracking"))) return { error: OFF };
  const res = await addManual(db, ctx, { taskId: str(form, "taskId"), day: str(form, "day"), duration: str(form, "duration"), billable: form.get("billable") === "on", note: str(form, "note") });
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "time.add", "TimeEntry", res.id);
  refresh(str(form, "taskId"));
  return { ok: res.warnings.length ? `Time added.\n${res.warnings.join("\n")}` : "Time added." };
}

export async function editEntryAction(id: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireStaff();
  const res = await editEntry(db, ctx, id, { duration: str(form, "duration"), day: str(form, "day"), billable: form.get("billable") === "on", note: str(form, "note"), reason: str(form, "reason") });
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "time.edit", "TimeEntry", id, { before: res.before, after: res.after, reason: str(form, "reason").slice(0, 200) });
  refresh(res.taskId);
  return { ok: `Saved (${formatMinutes(res.before)} became ${formatMinutes(res.after)}).${res.warnings.length ? `\n${res.warnings.join("\n")}` : ""}` };
}

export async function deleteEntryAction(id: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireStaff();
  const res = await deleteEntry(db, ctx, id, str(form, "reason"));
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "time.delete", "TimeEntry", id, { minutes: res.minutes, reason: str(form, "reason").slice(0, 200) });
  refresh(res.taskId);
  return { ok: "Removed." };
}

export async function taskBillableAction(taskId: string, billable: boolean, _form?: FormData): Promise<void> {
  const ctx = await requireStaff();
  const res = await setTaskBillable(db, ctx, taskId, billable);
  if (!res.ok) redirect(`/app/tasks/${taskId}?error=${encodeURIComponent(res.error)}`);
  await audit(ctx.consultancyId, ctx.userId, "task.billable", "Task", taskId, { billable });
  refresh(taskId);
}

export async function clientBudgetAction(clientId: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireStaff();
  const res = await setClientBudget(db, ctx, clientId, str(form, "hours"));
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "time.budget", "Client", clientId, { hours: str(form, "hours") || null });
  refresh();
  return { ok: "Saved." };
}
