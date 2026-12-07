import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth/context";
import { istToday } from "@/lib/time";
import { workloadBy } from "@/lib/tasks/rules";
import { taskWhere } from "@/lib/tasks/service";
import { TasksTabs } from "@/components/tasks-tabs";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Workload" };

export default async function WorkloadPage() {
  const ctx = await requireStaff();
  const [tasks, staff] = await Promise.all([
    db.task.findMany({ where: taskWhere(ctx, { status: { not: "DONE" } }), select: { assigneeId: true, status: true, dueDate: true, budgetMinutes: true } }),
    db.user.findMany({ where: { consultancyId: ctx.consultancyId, active: true, role: { not: "CLIENT_USER" } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  const work = workloadBy(tasks, istToday(new Date()));
  const rows = [...staff.map((s) => ({ id: s.id, name: s.name })), { id: "", name: "Unassigned" }].map((p) => ({ ...p, w: work.get(p.id) ?? { open: 0, inProgress: 0, overdue: 0, dueThisWeek: 0, budgetMinutes: 0 } }));
  const busiest = Math.max(1, ...rows.map((r) => r.w.open));

  return (
    <>
      <PageHeader eyebrow="Tasks" title="Workload" />
      <TasksTabs active="workload" />
      {tasks.length === 0 ? <Empty title="No open tasks" hint="When tasks are open you will see who is carrying how much, and who has work overdue." /> : (
        <Card className="overflow-x-auto !p-2">
          <table className="table">
            <thead><tr><th>Person</th><th>Open</th><th aria-label="Share of the busiest person" /><th>In progress</th><th>Due in 7 days</th><th>Overdue</th><th>Budgeted hours</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id || "none"}>
                  <td><Link className="font-semibold hover:underline" href={`/app/tasks?who=${r.id || "none"}`}>{r.name}</Link></td>
                  <td className="num">{r.w.open}</td>
                  <td style={{ width: "28%" }}><div className="h-2 rounded-full" style={{ width: `${Math.round((r.w.open / busiest) * 100)}%`, background: r.w.overdue ? "var(--red)" : "var(--blue)", minWidth: r.w.open ? 6 : 0 }} role="img" aria-label={`${r.w.open} of ${busiest}`} /></td>
                  <td>{r.w.inProgress}</td><td>{r.w.dueThisWeek}</td>
                  <td>{r.w.overdue ? <Badge tone="red">{r.w.overdue}</Badge> : <span className="faint">0</span>}</td>
                  <td>{r.w.budgetMinutes ? (r.w.budgetMinutes / 60).toFixed(1) : "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      <p className="faint mt-3 text-xs">Counts open tasks on the clients you can see. Click a name to see their tasks; admins can reassign many at once from the list.</p>
    </>
  );
}
