import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { clientScope, requireStaff } from "@/lib/auth/context";
import { moduleOn } from "@/lib/hr/gate";
import { parseDateInput } from "@/lib/hr/dates";
import { istDateKey, istToday } from "@/lib/time";
import { budgetWords, formatMinutes, timesheetGrid, weekDays, weekRange, weekStartOf } from "@/lib/timetrack/rules";
import { clientMonthStatus, entriesBetween } from "@/lib/timetrack/service";
import { taskWhere } from "@/lib/tasks/service";
import { ActionForm } from "@/components/action-form";
import { ModuleOff } from "@/components/people-tabs";
import { TimeEntries } from "@/components/time-entries";
import { TimeTabs } from "@/components/time-tabs";
import { Badge, Card, ErrorLine, Field, Notice, PageHeader, Stat } from "@/components/ui";
import { addManualAction, pickAndStart } from "./actions";

export const metadata: Metadata = { title: "Timesheet" };

const DAY = 86_400_000;
const head = (d: Date) => d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", timeZone: "UTC" });
const cell = (m: number) => (m ? formatMinutes(m) : "");

export default async function TimesheetPage({ searchParams }: { searchParams: Promise<{ week?: string; user?: string; error?: string; notice?: string }> }) {
  const ctx = await requireStaff();
  if (!(await moduleOn(ctx, "time_tracking"))) return <ModuleOff name="Time tracking" />;
  const sp = await searchParams;
  const now = new Date();
  const picked = parseDateInput(sp.week);
  const start = weekStartOf(picked && picked !== "invalid" ? picked : istToday(now));
  const prev = new Date(start.getTime() - 7 * DAY), next = new Date(start.getTime() + 7 * DAY);
  const key = (d: Date) => d.toISOString().slice(0, 10);

  const staff = ctx.role === "ADMIN" ? await db.user.findMany({ where: { consultancyId: ctx.consultancyId, active: true, role: { not: "CLIENT_USER" } }, select: { id: true, name: true }, orderBy: { name: "asc" } }) : [];
  const viewId = ctx.role === "ADMIN" && staff.some((s) => s.id === sp.user) ? sp.user! : ctx.userId;
  const viewName = viewId === ctx.userId ? "your" : `${staff.find((s) => s.id === viewId)?.name ?? "their"}'s`;
  const mine = viewId === ctx.userId;

  const range = weekRange(start);
  const [entries, tasks, clients] = await Promise.all([
    entriesBetween(db, ctx, viewId, range.from, range.to),
    mine ? db.task.findMany({ where: taskWhere(ctx, { status: { not: "DONE" } }), select: { id: true, title: true, billable: true, client: { select: { name: true } } }, orderBy: [{ client: { name: "asc" } }, { dueDate: "asc" }], take: 200 }) : Promise.resolve([]),
    db.client.findMany({ where: { ...clientScope(ctx), active: true, timeBudgetMinutes: { not: null } }, select: { id: true, name: true, timeBudgetMinutes: true }, orderBy: { name: "asc" } }),
  ]);
  const grid = timesheetGrid(entries, start);
  const days = weekDays(start);
  const today = istDateKey(now);
  const budgets = (await Promise.all(clients.map(async (c) => ({ c, s: await clientMonthStatus(db, ctx, c.id, c.timeBudgetMinutes, now) })))).filter((b) => b.s);
  const here = `/app/time?week=${key(start)}${viewId !== ctx.userId ? `&user=${viewId}` : ""}`;

  return (
    <>
      <PageHeader eyebrow="Time" title="Timesheet" />
      <TimeTabs active="timesheet" />
      {sp.error && <ErrorLine>{sp.error}</ErrorLine>}
      {sp.notice && <div className="mb-4 max-w-3xl"><Notice tone="red"><span className="whitespace-pre-line">{sp.notice}</span></Notice></div>}

      <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
        <Link className="btn btn-sm" href={`/app/time?week=${key(prev)}${viewId !== ctx.userId ? `&user=${viewId}` : ""}`}>← Earlier</Link>
        <strong>{days[0]!.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" })} to {days[6]!.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}</strong>
        <Link className="btn btn-sm" href={`/app/time?week=${key(next)}${viewId !== ctx.userId ? `&user=${viewId}` : ""}`}>Later →</Link>
        {key(start) !== key(weekStartOf(istToday(now))) && <Link className="underline" href="/app/time">This week</Link>}
        {ctx.role === "ADMIN" && (
          <form className="ml-auto flex items-center gap-2" action="/app/time">
            <input type="hidden" name="week" value={key(start)} />
            <select className="input" name="user" defaultValue={viewId} aria-label="Whose timesheet">{staff.map((s) => <option key={s.id} value={s.id}>{s.id === ctx.userId ? `${s.name} (you)` : s.name}</option>)}</select>
            <button className="btn btn-sm" type="submit">Show</button>
          </form>
        )}
      </div>

      <div className="mb-5 grid max-w-3xl gap-3 sm:grid-cols-3">
        <Stat label="This week" value={formatMinutes(grid.total)} hint={`on ${grid.rows.length} task${grid.rows.length === 1 ? "" : "s"}`} />
        <Stat label="Billable" value={formatMinutes(grid.billable)} tone="green" />
        <Stat label="Not billable" value={formatMinutes(grid.total - grid.billable)} tone="dim" />
      </div>

      <div className="grid gap-5 xl:grid-cols-[3fr_2fr]">
        <div className="grid content-start gap-5">
          <Card>
            <h2 className="h-section mb-3">{mine ? "Your week" : `${viewName} week`}</h2>
            {grid.rows.length === 0 ? <p className="dim text-sm">No time recorded this week.</p> : (
              <div className="overflow-x-auto">
                <table className="table">
                  <thead><tr><th>Task</th>{days.map((d) => <th key={key(d)} className={key(d) === today ? "text-[var(--blue-ink)]" : ""}>{head(d)}</th>)}<th>Total</th></tr></thead>
                  <tbody>
                    {grid.rows.map((r) => (
                      <tr key={r.taskId}>
                        <td><Link className="hover:underline" href={`/app/tasks/${r.taskId}`}>{r.title}</Link><div className="faint text-xs">{r.client}</div></td>
                        {r.perDay.map((m, i) => <td key={i}>{cell(m)}</td>)}
                        <td><strong>{formatMinutes(r.total)}</strong></td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot><tr><td><strong>Total</strong></td>{grid.dayTotals.map((m, i) => <td key={i}>{cell(m)}</td>)}<td><strong>{formatMinutes(grid.total)}</strong></td></tr></tfoot>
                </table>
              </div>
            )}
          </Card>
          <Card>
            <h2 className="h-section mb-3">Entries</h2>
            <TimeEntries ctx={ctx} showTask entries={[...entries].reverse().map((e) => ({ id: e.id, userId: e.userId, userName: staff.find((s) => s.id === e.userId)?.name ?? ctx.name, startedAt: e.startedAt, endedAt: e.endedAt, minutes: e.minutes, billable: e.billable, note: e.note, source: e.source, editReason: e.editReason, editedAt: null, invoiceId: e.invoiceId, taskTitle: e.taskTitle, clientName: e.clientName }))} empty="Nothing to show for this week." />
          </Card>
        </div>

        <div className="grid content-start gap-5">
          {mine && (
            <>
              <Card>
                <h2 className="h-section mb-3">Start a timer</h2>
                {tasks.length === 0 ? <p className="dim text-sm">No open tasks to track time on.</p> : (
                  <form action={pickAndStart.bind(null, here)} className="grid gap-3">
                    <Field label="Task"><select className="input" name="taskId" required>{tasks.map((t) => <option key={t.id} value={t.id}>{t.client.name} · {t.title}</option>)}</select></Field>
                    <div><button className="btn btn-sm btn-primary" type="submit">Start</button></div>
                  </form>
                )}
              </Card>
              <Card>
                <h2 className="h-section mb-3">Add time worked earlier</h2>
                <ActionForm action={addManualAction} submit="Add time" resetOnOk>
                  <Field label="Task"><select className="input" name="taskId" required>{tasks.map((t) => <option key={t.id} value={t.id}>{t.client.name} · {t.title}</option>)}</select></Field>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Time" hint="1h 30m, 1:30 or 1.5 (hours)"><input className="input" name="duration" required /></Field>
                    <Field label="Day"><input className="input" type="date" name="day" required defaultValue={today} /></Field>
                  </div>
                  <Field label="Note (optional)"><input className="input" name="note" maxLength={300} /></Field>
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="billable" defaultChecked /> Billable</label>
                </ActionForm>
              </Card>
            </>
          )}
          {budgets.length > 0 && (
            <Card>
              <h2 className="h-section mb-3">Hours budget this month</h2>
              <ul className="grid gap-2 text-sm">
                {budgets.map(({ c, s }) => <li key={c.id}><Badge tone={s!.level === "ok" ? "green" : "red"}>{s!.pct}%</Badge> {budgetWords(s!, c.name)}</li>)}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
