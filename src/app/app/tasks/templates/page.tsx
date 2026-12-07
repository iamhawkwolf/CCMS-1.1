import type { Metadata } from "next";
import { db } from "@/lib/db";
import { clientScope, requireStaff } from "@/lib/auth/context";
import { RECURRENCES, RECURRENCE_LABEL, isRecurrence, readChecklist, readSubtasks, subtaskLines } from "@/lib/tasks/rules";
import { assignableUsers } from "@/lib/tasks/service";
import { ActionForm } from "@/components/action-form";
import { TasksTabs } from "@/components/tasks-tabs";
import { Badge, Card, Empty, ErrorLine, Field, Notice, PageHeader } from "@/components/ui";
import { applyTemplateAction, deleteTemplateAction, saveTemplateAction } from "../actions";

export const metadata: Metadata = { title: "Task templates" };

interface T { id?: string; clientId?: string; name?: string; title?: string; description?: string | null; dueInDays?: number; recurrence?: string | null; checklist?: unknown; subtasks?: unknown }

function Fields({ t, clients }: { t: T; clients?: { id: string; name: string }[] }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {clients && <Field label="Client"><select className="input" name="clientId" required defaultValue={t.clientId ?? ""}>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>}
      <Field label="Template name" hint="For your list, e.g. Monthly payroll"><input className="input" name="name" required maxLength={80} defaultValue={t.name ?? ""} /></Field>
      <Field label="Task title"><input className="input" name="title" required maxLength={160} defaultValue={t.title ?? ""} /></Field>
      <Field label="Days to finish" hint="From the day you use the template"><input className="input" name="dueInDays" inputMode="numeric" defaultValue={t.dueInDays ?? 7} /></Field>
      <Field label="Repeats"><select className="input" name="recurrence" defaultValue={t.recurrence ?? ""}><option value="">Does not repeat</option>{RECURRENCES.map((r) => <option key={r} value={r}>{RECURRENCE_LABEL[r]}</option>)}</select></Field>
      <div className="sm:col-span-2"><Field label="Details (optional)"><textarea className="input" name="description" rows={2} defaultValue={t.description ?? ""} /></Field></div>
      <Field label="Checklist" hint="One item per line"><textarea className="input" name="checklist" rows={4} defaultValue={readChecklist(t.checklist).join("\n")} /></Field>
      <Field label="Sub-tasks" hint="One per line: title | days to finish"><textarea className="input" name="subtasks" rows={4} defaultValue={subtaskLines(readSubtasks(t.subtasks))} placeholder="Collect attendance | 2" /></Field>
    </div>
  );
}

export default async function TemplatesPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const ctx = await requireStaff();
  const { error } = await searchParams;
  const [clients, templates] = await Promise.all([
    db.client.findMany({ where: { ...clientScope(ctx), active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.taskTemplate.findMany({ where: { consultancyId: ctx.consultancyId, client: clientScope(ctx) }, orderBy: [{ clientId: "asc" }, { name: "asc" }], include: { client: { select: { name: true } } } }),
  ]);
  const people = new Map<string, { id: string; name: string }[]>();
  for (const c of clients) if (templates.some((t) => t.clientId === c.id)) people.set(c.id, await assignableUsers(db, ctx.consultancyId, c.id));

  return (
    <>
      <PageHeader eyebrow="Tasks" title="Templates" />
      <TasksTabs active="templates" />
      {error && <ErrorLine>{error}</ErrorLine>}
      <div className="mb-5 max-w-3xl"><Notice>A template is the task you set up again and again for one client, with its checklist and sub-tasks. Use it and everything is created in one click, due dates counted from today.</Notice></div>

      <div className="grid gap-5 xl:grid-cols-[3fr_2fr]">
        <div className="grid content-start gap-4">
          {templates.length === 0 ? <Empty title="No templates yet" hint="Make one with the form, for example a monthly payroll run with its checklist." /> : templates.map((t) => (
            <Card key={t.id}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="h-section">{t.name}</h2>
                  <p className="faint text-xs">{t.client.name} · {t.dueInDays} day{t.dueInDays === 1 ? "" : "s"} to finish{isRecurrence(t.recurrence) ? ` · ${RECURRENCE_LABEL[t.recurrence].toLowerCase()}` : ""} · {readChecklist(t.checklist).length} checklist item(s) · {readSubtasks(t.subtasks).length} sub-task(s)</p>
                </div>
                <form action={applyTemplateAction.bind(null, t.id)} className="flex items-end gap-2">
                  <label className="field"><span>Owner</span>
                    <select className="input" name="assigneeId" defaultValue={ctx.userId}><option value="">Nobody yet</option>{(people.get(t.clientId) ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                  </label>
                  <button className="btn btn-sm btn-primary" type="submit">Create task</button>
                </form>
              </div>
              <details className="mt-3">
                <summary className="dim cursor-pointer text-sm">Edit or delete</summary>
                <div className="mt-3">
                  <ActionForm action={saveTemplateAction.bind(null, t.id)} submit="Save template"><input type="hidden" name="clientId" value={t.clientId} /><Fields t={t} /></ActionForm>
                  <form action={deleteTemplateAction.bind(null, t.id)} className="mt-3"><button className="btn btn-sm btn-danger" type="submit">Delete template</button></form>
                </div>
              </details>
            </Card>
          ))}
        </div>
        <Card className="content-start">
          <h2 className="h-section mb-3">New template</h2>
          {clients.length === 0 ? <p className="dim text-sm">Add a client first.</p> : (
            <ActionForm action={saveTemplateAction.bind(null, null)} submit="Save template" resetOnOk><Fields t={{}} clients={clients} /></ActionForm>
          )}
          <Badge tone="dim">Tip</Badge> <span className="faint text-xs">Tasks you make from a template are normal tasks. Changing the template later does not change them.</span>
        </Card>
      </div>
    </>
  );
}
