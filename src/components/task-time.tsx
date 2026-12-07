import type { Ctx } from "@/lib/auth/context";
import { db } from "@/lib/db";
import { moduleOn } from "@/lib/hr/gate";
import { budgetStatus, budgetWords, formatMinutes } from "@/lib/timetrack/rules";
import { taskTime } from "@/lib/timetrack/service";
import { addManualAction, startTimerAction, stopTimerAction, taskBillableAction } from "@/app/app/time/actions";
import { istDateKey } from "@/lib/time";
import { ActionForm } from "./action-form";
import { TimeEntries } from "./time-entries";
import { Badge, Card, Field } from "./ui";

/** The Time card on a task: start or stop the timer, the budget, the entries, and a form to type in time worked earlier. */
export async function TaskTime({ ctx, task }: { ctx: Ctx; task: { id: string; clientId: string; budgetMinutes: number | null; billable: boolean } }) {
  if (!(await moduleOn(ctx, "time_tracking", task.clientId))) return null;
  const [t, mine] = await Promise.all([taskTime(db, ctx, task.id), db.timeEntry.findFirst({ where: { userId: ctx.userId, endedAt: null }, select: { taskId: true } })]);
  const budget = budgetStatus(t.total, task.budgetMinutes);
  const here = mine?.taskId === task.id;
  const back = `/app/tasks/${task.id}`;
  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="h-section">Time</h2>
        {here
          ? <form action={stopTimerAction.bind(null, back)}><button className="btn btn-sm btn-danger" type="submit">Stop timer</button></form>
          : <form action={startTimerAction.bind(null, task.id, back)}><button className="btn btn-sm btn-primary" type="submit">{mine ? "Switch timer to this task" : "Start timer"}</button></form>}
      </div>
      <p className="text-sm"><strong>{formatMinutes(t.total)}</strong> tracked <span className="dim">· {formatMinutes(t.billable)} billable</span></p>
      {budget && <p className="mt-1"><Badge tone={budget.level === "ok" ? "green" : "red"}>{budgetWords(budget, "Budget")}</Badge></p>}
      <form action={taskBillableAction.bind(null, task.id, !task.billable)} className="mt-2 text-sm">
        <span className="dim">New time on this task is {task.billable ? "billable" : "not billable"}. </span><button className="underline" type="submit">Make it {task.billable ? "not billable" : "billable"}</button>
      </form>
      <div className="mt-4"><TimeEntries ctx={ctx} entries={t.entries.map((e) => ({ id: e.id, userId: e.userId, userName: e.user.name, startedAt: e.startedAt, endedAt: e.endedAt, minutes: e.minutes, billable: e.billable, note: e.note, source: e.source, editReason: e.editReason, editedAt: e.editedAt, invoiceId: e.invoiceId }))} /></div>
      <details className="mt-4">
        <summary className="cursor-pointer text-sm">Add time worked earlier</summary>
        <div className="mt-3">
          <ActionForm action={addManualAction} submit="Add time" resetOnOk>
            <input type="hidden" name="taskId" value={task.id} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Time" hint="1h 30m, 1:30 or 1.5 (hours)"><input className="input" name="duration" required /></Field>
              <Field label="Day"><input className="input" type="date" name="day" required defaultValue={istDateKey(new Date())} /></Field>
              <div className="sm:col-span-2"><Field label="Note (optional)"><input className="input" name="note" maxLength={300} /></Field></div>
              <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="billable" defaultChecked={task.billable} /> Billable</label>
            </div>
          </ActionForm>
        </div>
      </details>
    </Card>
  );
}
