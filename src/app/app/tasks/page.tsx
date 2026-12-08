import type { Metadata } from "next";
import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { clientScope, requireStaff } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { addDays, istToday } from "@/lib/time";
import { RECURRENCE_LABEL, STATUS_LABEL, isRecurrence } from "@/lib/tasks/rules";
import { taskWhere } from "@/lib/tasks/service";
import { Badge, ButtonLink, Card, DueBadge, Empty, ErrorLine, Notice, PageHeader, fmtDate } from "@/components/ui";
import { TasksTabs } from "@/components/tasks-tabs";
import { SavedFilters } from "@/components/saved-filters";
import { bulkReassignAction, bulkStatusAction, completeTask, moveTask } from "./actions";

export const metadata: Metadata = { title: "Tasks" };

type Sp = { view?: string; show?: string; who?: string; client?: string; notice?: string; error?: string };

export default async function TasksPage({ searchParams }: { searchParams: Promise<Sp> }) {
  const ctx = await requireStaff();
  const sp = await searchParams;
  const board = sp.view === "board";
  const showDone = sp.show === "done";
  const who = sp.who ?? "all";

  const [clients, staff] = await Promise.all([
    db.client.findMany({ where: { ...clientScope(ctx), active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.user.findMany({ where: { consultancyId: ctx.consultancyId, active: true, role: { not: "CLIENT_USER" } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);

  const today = istToday(new Date());
  const extra: Prisma.TaskWhereInput = {};
  if (sp.client && clients.some((c) => c.id === sp.client)) extra.clientId = sp.client;
  if (who === "me") extra.assigneeId = ctx.userId;
  else if (who === "none") extra.assigneeId = null;
  else if (staff.some((s) => s.id === who)) extra.assigneeId = who;
  // The board always shows all three columns; the list shows pending or finished work.
  if (!board) extra.status = showDone ? "DONE" : { not: "DONE" };
  else extra.OR = [{ status: { not: "DONE" } }, { status: "DONE", completedAt: { gte: addDays(today, -14) } }];

  const tasks = await db.task.findMany({
    where: taskWhere(ctx, extra),
    orderBy: showDone && !board ? { completedAt: "desc" } : { dueDate: "asc" },
    take: 300,
    include: {
      client: { select: { id: true, name: true } }, assignee: { select: { name: true } }, parent: { select: { id: true, title: true } },
      children: { select: { status: true } }, checklist: { select: { done: true } }, _count: { select: { comments: true, attachments: true } },
    },
  });
  const canBulk = can(ctx.role, "tasks.bulk");
  const back = `/app/tasks${board ? "?view=board" : showDone ? "?show=done" : ""}`;
  const staffName = new Map(staff.map((s) => [s.id, s.name]));

  const progress = (t: (typeof tasks)[number]) => {
    const bits: string[] = [];
    if (t.children.length) bits.push(`${t.children.filter((c) => c.status === "DONE").length}/${t.children.length} sub-tasks`);
    if (t.checklist.length) bits.push(`${t.checklist.filter((c) => c.done).length}/${t.checklist.length} ticked`);
    return bits.join(" · ");
  };
  const title = (t: (typeof tasks)[number]) => (
    <>
      {t.complianceKind && <Badge tone="dim">{t.complianceKind}</Badge>}{" "}
      <Link href={`/app/tasks/${t.id}`} className="font-semibold hover:underline">{t.title}</Link>
      {isRecurrence(t.recurrence) && <span className="faint ml-1 text-xs" title={RECURRENCE_LABEL[t.recurrence]}>↻</span>}
      {t.parent && <div className="faint text-xs">Sub-task of <Link href={`/app/tasks/${t.parent.id}`} className="hover:underline">{t.parent.title}</Link></div>}
      {(progress(t) || t._count.comments > 0 || t._count.attachments > 0) && (
        <div className="faint text-xs">{[progress(t), t._count.comments ? `${t._count.comments} comment${t._count.comments === 1 ? "" : "s"}` : "", t._count.attachments ? `${t._count.attachments} file${t._count.attachments === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ")}</div>
      )}
    </>
  );

  return (
    <>
      <PageHeader eyebrow="Tasks" title={board ? "Board" : showDone ? "Completed" : "Everything pending, earliest first"}>
        {!board && <Link className="btn btn-sm" href={showDone ? "/app/tasks" : "/app/tasks?show=done"}>{showDone ? "Show pending" : "Show completed"}</Link>}
        <Link className="btn btn-sm" href="/app/export">Export</Link>
        <ButtonLink href="/app/tasks/new" primary>New task</ButtonLink>
      </PageHeader>
      <TasksTabs active={board ? "board" : "list"} />
      {sp.error && <ErrorLine>{sp.error}</ErrorLine>}
      {sp.notice && <div className="mb-4"><Notice tone="green">{sp.notice}</Notice></div>}

      <SavedFilters ctx={ctx} scope="TASKS" current={{ view: sp.view, show: sp.show, who: sp.who === "all" ? undefined : sp.who, client: sp.client }} />
      <form method="get" className="mb-5 flex flex-wrap items-end gap-3" aria-label="Filter tasks">
        {board && <input type="hidden" name="view" value="board" />}
        {!board && showDone && <input type="hidden" name="show" value="done" />}
        <label className="field"><span>Owner</span>
          <select className="input" name="who" defaultValue={who}>
            <option value="all">Everyone</option><option value="me">Me</option><option value="none">Nobody (unassigned)</option>
            {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label className="field"><span>Client</span>
          <select className="input" name="client" defaultValue={sp.client ?? ""}><option value="">All clients</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        </label>
        <button className="btn btn-sm" type="submit">Filter</button>
      </form>

      {tasks.length === 0 ? (
        <Empty title={showDone && !board ? "Nothing completed yet" : "You're all caught up"} hint="Compliance filings appear here automatically once a client has registrations. You can also add your own, repeating or not." action={<ButtonLink href="/app/tasks/new" primary>New task</ButtonLink>} />
      ) : board ? (
        <div className="grid gap-4 lg:grid-cols-3">
          {(["TODO", "IN_PROGRESS", "DONE"] as const).map((col) => {
            const items = tasks.filter((t) => t.status === col);
            return (
              <section key={col} className="glass-flat p-3" aria-label={STATUS_LABEL[col]}>
                <h2 className="h-section mb-3 flex items-center justify-between">{STATUS_LABEL[col]} <Badge tone={col === "DONE" ? "green" : "dim"}>{items.length}</Badge></h2>
                <div className="grid gap-3">
                  {items.length === 0 && <p className="faint px-1 text-sm">{col === "DONE" ? "Nothing finished in the last 14 days" : "Nothing here"}</p>}
                  {items.map((t) => (
                    <article key={t.id} className="glass p-3">
                      <div className="text-sm">{title(t)}</div>
                      <div className="faint mt-1 text-xs">{t.client.name} · {t.assignee?.name ?? "Unassigned"}</div>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs"><span className="mr-1">{fmtDate(t.dueDate)}</span><DueBadge due={t.dueDate} done={t.status === "DONE"} /></span>
                        <span className="flex gap-1">
                          {col !== "TODO" && <form action={moveTask.bind(null, t.id, "TODO")}><button className="btn btn-sm" type="submit">{col === "DONE" ? "Reopen" : "Back"}</button></form>}
                          {col === "TODO" && <form action={moveTask.bind(null, t.id, "IN_PROGRESS")}><button className="btn btn-sm" type="submit">Start</button></form>}
                          {col !== "DONE" && <form action={completeTask.bind(null, t.id)}><button className="btn btn-sm btn-primary" type="submit">Done</button></form>}
                        </span>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <>
          <Card className="overflow-x-auto !p-2">
            <table className="table">
              <thead><tr>{!showDone && <th aria-label="Select" />}<th>Task</th><th>Client</th><th>Due</th><th>Owner</th><th /></tr></thead>
              <tbody>
                {tasks.map((t) => (
                  <tr key={t.id}>
                    {!showDone && <td><input type="checkbox" name="id" value={t.id} form="bulk-form" aria-label={`Select ${t.title}`} /></td>}
                    <td>{title(t)}</td>
                    <td><Link href={`/app/clients/${t.client.id}`} className="hover:underline">{t.client.name}</Link></td>
                    <td><div>{fmtDate(t.dueDate)}</div><DueBadge due={t.dueDate} done={t.status === "DONE"} /></td>
                    <td className="dim whitespace-nowrap">{t.assignee?.name ?? "Unassigned"}</td>
                    <td>{t.status !== "DONE" && <form action={completeTask.bind(null, t.id)}><button className="btn btn-sm" type="submit">Mark done</button></form>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          {!showDone && (
            <form id="bulk-form" action={bulkStatusAction} className="mt-4 flex flex-wrap items-end gap-3">
              <input type="hidden" name="back" value={back} />
              <label className="field"><span>Change the ticked tasks to</span>
                <select className="input" name="status" defaultValue="DONE"><option value="DONE">Done</option><option value="IN_PROGRESS">In progress</option><option value="TODO">To do</option></select>
              </label>
              <button className="btn btn-sm btn-primary" type="submit">Change status</button>
              {canBulk && (
                <>
                  <label className="field"><span>or move them to</span>
                    <select className="input" name="assigneeId" defaultValue="">
                      <option value="">Nobody (unassign)</option>
                      {staff.map((s) => <option key={s.id} value={s.id}>{s.name}{staffName.get(ctx.userId) === s.name ? " (me)" : ""}</option>)}
                    </select>
                  </label>
                  <button className="btn btn-sm" type="submit" formAction={bulkReassignAction}>Reassign</button>
                </>
              )}
              <span className="faint text-xs">Tick tasks in the list first. A task that cannot be finished yet (open sub-tasks, a filing with no acknowledgement) is left as it is and reported.</span>
            </form>
          )}
          {tasks.length === 300 && <p className="faint mt-3 text-xs">Showing the first 300. Use the filters to narrow it down.</p>}
        </>
      )}
    </>
  );
}
