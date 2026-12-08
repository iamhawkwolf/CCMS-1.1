import Link from "next/link";
import { db } from "@/lib/db";
import type { Ctx } from "@/lib/auth/context";
import { taskWhere } from "@/lib/tasks/service";
import { Badge, Card, DueBadge, fmtDate } from "@/components/ui";

/** The tasks linked to one record (an employee, an invoice or a requisition), with a shortcut to add another. */
export async function LinkedTasks({ ctx, type, id, clientId }: { ctx: Ctx; type: "EMPLOYEE" | "INVOICE" | "REQUISITION"; id: string; clientId: string }) {
  const tasks = await db.task.findMany({ where: taskWhere(ctx, { linkedType: type, linkedId: id }), orderBy: [{ status: "asc" }, { dueDate: "asc" }], take: 20, include: { assignee: { select: { name: true } } } });
  return (
    <Card className="mt-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="h-section">Tasks about this</h2>
        <Link className="btn btn-sm" href={`/app/tasks/new?client=${clientId}&linkedType=${type}&linkedId=${id}`}>Add a task</Link>
      </div>
      {tasks.length === 0 ? <p className="dim text-sm">No tasks yet. Add one to track a follow-up on this record.</p> : (
        <ul className="grid gap-2 text-sm">
          {tasks.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-2">
              <Link className={`hover:underline ${t.status === "DONE" ? "dim line-through" : "font-semibold"}`} href={`/app/tasks/${t.id}`}>{t.title}</Link>
              <span className="faint text-xs">{t.assignee?.name ?? "Unassigned"} · {fmtDate(t.dueDate)}</span>
              {t.status === "DONE" ? <Badge tone="green">Done</Badge> : <DueBadge due={t.dueDate} />}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
