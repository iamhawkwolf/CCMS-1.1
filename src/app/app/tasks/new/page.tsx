import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { clientScope, requireStaff } from "@/lib/auth/context";
import { RECURRENCES, RECURRENCE_LABEL, isLinkType } from "@/lib/tasks/rules";
import { linkLabels } from "@/lib/tasks/service";
import { addDays, istToday } from "@/lib/time";
import { isoDate } from "@/lib/hr/dates";
import { ActionForm } from "@/components/action-form";
import { TasksTabs } from "@/components/tasks-tabs";
import { Card, Field, Notice, PageHeader } from "@/components/ui";
import { createTaskAction } from "../actions";

export const metadata: Metadata = { title: "New task" };

export default async function NewTaskPage({ searchParams }: { searchParams: Promise<{ client?: string; linkedType?: string; linkedId?: string }> }) {
  const ctx = await requireStaff();
  const sp = await searchParams;
  const [clients, staff] = await Promise.all([
    db.client.findMany({ where: { ...clientScope(ctx), active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.user.findMany({ where: { consultancyId: ctx.consultancyId, active: true, role: { not: "CLIENT_USER" } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const link = isLinkType(sp.linkedType) && sp.linkedId ? { type: sp.linkedType, id: sp.linkedId } : null;
  const label = link ? (await linkLabels(db, [{ linkedType: link.type, linkedId: link.id }])).get(`${link.type}:${link.id}`) : undefined;

  return (
    <>
      <PageHeader eyebrow="Tasks" title="New task" back="/app/tasks" />
      <TasksTabs active="list" />
      {clients.length === 0 ? <Notice>Add a client first. Tasks belong to a client.</Notice> : (
        <div className="max-w-3xl">
          <Card>
            <ActionForm action={createTaskAction} submit="Create task" className="grid gap-4 sm:grid-cols-2">
              <Field label="Client"><select className="input" name="clientId" required defaultValue={sp.client ?? ""}>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
              <Field label="Owner" hint="Only people on that client can take it"><select className="input" name="assigneeId" defaultValue={ctx.userId}><option value="">Nobody yet</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
              <div className="sm:col-span-2"><Field label="What needs doing"><input className="input" name="title" required maxLength={160} placeholder="Monthly payroll run" /></Field></div>
              <div className="sm:col-span-2"><Field label="Details (optional)"><textarea className="input" name="description" rows={3} maxLength={4000} /></Field></div>
              <Field label="Due date"><input className="input" type="date" name="dueDate" required defaultValue={isoDate(addDays(istToday(new Date()), 7))} /></Field>
              <Field label="Repeats" hint="The next one is made when you finish this one"><select className="input" name="recurrence" defaultValue=""><option value="">Does not repeat</option>{RECURRENCES.map((r) => <option key={r} value={r}>{RECURRENCE_LABEL[r]}</option>)}</select></Field>
              <Field label="Budget hours (optional)" hint="Time tracking warns when you get close"><input className="input" name="budgetHours" inputMode="decimal" placeholder="6" /></Field>
              {link && (
                <div className="sm:col-span-2 text-sm"><input type="hidden" name="linkedType" value={link.type} /><input type="hidden" name="linkedId" value={link.id} />
                  <span className="dim">Linked to {link.type.toLowerCase()}: </span><strong>{label ?? "record"}</strong></div>
              )}
            </ActionForm>
          </Card>
          <p className="dim mt-4 text-sm">Setting up the same work again and again for a client? <Link className="underline" href="/app/tasks/templates">Make a template</Link> with its checklist and sub-tasks.</p>
        </div>
      )}
    </>
  );
}
