import type { Metadata } from "next";
import { ActivityTimeline } from "@/components/activity-timeline";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { isFilingKind } from "@/lib/compliance/rules";
import { istToday } from "@/lib/time";
import { isoDate } from "@/lib/hr/dates";
import { ATTACHMENT_KINDS, KIND_LABEL, LINK_LABEL, RECURRENCES, RECURRENCE_LABEL, STATUS_LABEL, isRecurrence } from "@/lib/tasks/rules";
import { assignableUsers, linkLabels, linkText, taskFor } from "@/lib/tasks/service";
import { FILE_TYPES_HELP } from "@/lib/vault/rules";
import { ActionForm } from "@/components/action-form";
import { TaskTime } from "@/components/task-time";
import { TasksTabs } from "@/components/tasks-tabs";
import { Badge, ButtonLink, Card, DueBadge, ErrorLine, Field, PageHeader, fmtDate } from "@/components/ui";
import {
  addChecklistAction, addSubtaskAction, attachAction, commentAction, completeTask, deleteTaskAction, markFiledAction, moveTask, reassignAction, removeAttachmentAction, removeChecklistAction, toggleChecklistAction, updateTaskAction,
} from "../actions";

export const metadata: Metadata = { title: "Task" };

const kb = (n: number) => (n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const when = (d: Date) => d.toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });

export default async function TaskPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const ctx = await requireStaff();
  const { id } = await params;
  const { error } = await searchParams;
  const t = await taskFor(db, ctx, id);
  if (!t) notFound();

  const [people, everyone, labels, invoices, employees, requisitions] = await Promise.all([
    assignableUsers(db, ctx.consultancyId, t.clientId),
    db.user.findMany({ where: { consultancyId: ctx.consultancyId }, select: { id: true, name: true } }),
    linkLabels(db, [{ linkedType: t.linkedType, linkedId: t.linkedId }]),
    db.invoice.findMany({ where: { clientId: t.clientId }, orderBy: { issueDate: "desc" }, take: 30, select: { id: true, number: true } }),
    db.employee.findMany({ where: { clientId: t.clientId }, orderBy: { name: "asc" }, take: 200, select: { id: true, name: true } }),
    db.requisition.findMany({ where: { clientId: t.clientId }, orderBy: { createdAt: "desc" }, take: 30, select: { id: true, title: true } }),
  ]);
  const name = new Map(everyone.map((u) => [u.id, u.name]));
  const generated = !!t.complianceKind;
  const done = t.status === "DONE";
  const link = linkText(t.linkedType, t.linkedId, labels);
  const currentLink = t.linkedType && t.linkedId ? `${t.linkedType}:${t.linkedId}` : "";
  const openChecklist = t.checklist.filter((c) => !c.done).length;
  const openSubs = t.children.filter((c) => c.status !== "DONE").length;
  const filing = isFilingKind(t.complianceKind);
  const hasAck = t.attachments.some((a) => a.kind === "ACKNOWLEDGEMENT");

  return (
    <>
      <PageHeader eyebrow={t.client.name} title={t.title} back="/app/tasks">
        <Badge tone={done ? "green" : t.status === "IN_PROGRESS" ? "blue" : "dim"}>{STATUS_LABEL[t.status]}</Badge>
        {t.complianceKind && <Badge tone="dim">{t.complianceKind}</Badge>}
        {isRecurrence(t.recurrence) && <Badge tone="dim">↻ {RECURRENCE_LABEL[t.recurrence]}</Badge>}
        <DueBadge due={t.dueDate} done={done} />
      </PageHeader>
      <TasksTabs active="list" />
      {error && <ErrorLine>{error}</ErrorLine>}
      {t.parent && <p className="dim mb-4 text-sm">Sub-task of <Link className="underline" href={`/app/tasks/${t.parent.id}`}>{t.parent.title}</Link></p>}

      <div className="grid gap-5 xl:grid-cols-[3fr_2fr]">
        <div className="grid content-start gap-5">
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="h-section">Status</h2>
              <div className="flex flex-wrap gap-2">
                {t.status !== "TODO" && <form action={moveTask.bind(null, id, "TODO")}><button className="btn btn-sm" type="submit">{done ? "Reopen" : "Back to to do"}</button></form>}
                {t.status === "TODO" && <form action={moveTask.bind(null, id, "IN_PROGRESS")}><button className="btn btn-sm" type="submit">Start</button></form>}
                {!done && !filing && <form action={completeTask.bind(null, id)}><button className="btn btn-sm btn-primary" type="submit">Mark done</button></form>}
              </div>
            </div>
            {!done && filing && (
              <form action={markFiledAction.bind(null, id)} className="mt-4 grid gap-3 border-t pt-4 sm:grid-cols-2" style={{ borderColor: "var(--glass-border)" }}>
                <Field label="Filed on" hint="The date on the acknowledgement"><input className="input" type="date" name="filedOn" required defaultValue={isoDate(istToday(new Date()))} max={isoDate(istToday(new Date()))} /></Field>
                <div className="text-sm">
                  <div className="eyebrow mb-1">Acknowledgement</div>
                  {hasAck ? <Badge tone="green">Attached</Badge> : <Badge tone="red">Not attached yet</Badge>}
                  {!hasAck && <p className="faint mt-1 text-xs">A filing is marked filed only with its acknowledgement. Attach it under Files, kind Acknowledgement.</p>}
                </div>
                {!hasAck && ctx.role === "ADMIN" && <div className="sm:col-span-2"><Field label="Admin only: file without an acknowledgement" hint="Say why (at least 5 characters). It is recorded in the comments and the audit log."><input className="input" name="overrideReason" maxLength={200} placeholder="Nil return: no acknowledgement issued" /></Field></div>}
                <div className="sm:col-span-2"><button className="btn btn-sm btn-primary" type="submit">Mark as filed</button></div>
              </form>
            )}
            {!done && (openSubs > 0 || openChecklist > 0) && <p className="dim mt-3 text-sm">To finish: {[openSubs ? `${openSubs} sub-task${openSubs === 1 ? "" : "s"}` : "", openChecklist ? `${openChecklist} checklist item${openChecklist === 1 ? "" : "s"}` : ""].filter(Boolean).join(" and ")} still open.</p>}
            {isRecurrence(t.recurrence) && !done && <p className="faint mt-3 text-xs">Finishing this makes the next one ({RECURRENCE_LABEL[t.recurrence].toLowerCase()}) automatically.</p>}
            {done && t.completedAt && <p className="faint mt-3 text-xs">{filing && t.filedOn ? `Filed on ${fmtDate(t.filedOn)}, ticked off here on ${fmtDate(t.completedAt)}.` : `Finished on ${fmtDate(t.completedAt)}.`}</p>}
          </Card>

          <Card>
            <h2 className="h-section mb-3">Checklist {t.checklist.length > 0 && <span className="faint text-sm font-normal">{t.checklist.length - openChecklist} of {t.checklist.length}</span>}</h2>
            {t.checklist.length === 0 && <p className="dim mb-3 text-sm">No checklist yet. Add the steps that must be ticked off.</p>}
            <ul className="mb-3 grid gap-1">
              {t.checklist.map((c) => (
                <li key={c.id} className="flex items-center gap-2 text-sm">
                  <form action={toggleChecklistAction.bind(null, id, c.id)}><button type="submit" className="icon-btn" aria-label={c.done ? `Untick ${c.text}` : `Tick ${c.text}`} aria-pressed={c.done}>{c.done ? "☑" : "☐"}</button></form>
                  <span className={c.done ? "dim line-through" : ""}>{c.text}</span>
                  <form action={removeChecklistAction.bind(null, id, c.id)} className="ml-auto"><button type="submit" className="faint text-xs hover:underline" aria-label={`Remove ${c.text}`}>Remove</button></form>
                </li>
              ))}
            </ul>
            <ActionForm action={addChecklistAction.bind(null, id)} submit="Add to checklist" resetOnOk>
              <Field label="One item per line"><textarea className="input" name="items" rows={2} placeholder="Collect attendance&#10;Verify overtime" /></Field>
            </ActionForm>
          </Card>

          <Card>
            <h2 className="h-section mb-3">Sub-tasks {t.children.length > 0 && <span className="faint text-sm font-normal">{t.children.length - openSubs} of {t.children.length} done</span>}</h2>
            {t.children.length > 0 && (
              <table className="table mb-3">
                <thead><tr><th>Sub-task</th><th>Due</th><th>Owner</th><th /></tr></thead>
                <tbody>
                  {t.children.map((c) => (
                    <tr key={c.id}>
                      <td><Link href={`/app/tasks/${c.id}`} className={`hover:underline ${c.status === "DONE" ? "dim line-through" : ""}`}>{c.title}</Link></td>
                      <td>{fmtDate(c.dueDate)}</td><td className="dim">{c.assignee?.name ?? "Unassigned"}</td>
                      <td>{c.status !== "DONE" && <form action={completeTask.bind(null, c.id)}><button className="btn btn-sm" type="submit">Done</button></form>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {t.parentId ? <p className="faint text-xs">A sub-task cannot have its own sub-tasks. Use its checklist.</p> : (
              <ActionForm action={addSubtaskAction.bind(null, id, t.clientId)} submit="Add sub-task" resetOnOk className="grid gap-3 sm:grid-cols-3">
                <div className="sm:col-span-3"><Field label="Sub-task"><input className="input" name="title" maxLength={160} required /></Field></div>
                <Field label="Due"><input className="input" type="date" name="dueDate" required defaultValue={isoDate(t.dueDate)} /></Field>
                <Field label="Owner"><select className="input" name="assigneeId" defaultValue={t.assigneeId ?? ""}><option value="">Nobody yet</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
              </ActionForm>
            )}
          </Card>

          <Card>
            <h2 className="h-section mb-3">Comments</h2>
            {t.comments.length === 0 && <p className="dim mb-3 text-sm">No comments yet. Use @ and a name to tell someone.</p>}
            <div className="mb-4 grid gap-3">
              {t.comments.map((c) => (
                <div key={c.id} className="glass-flat p-3 text-sm">
                  <div className="faint mb-1 text-xs"><strong className="text-[var(--ink)]">{name.get(c.authorId) ?? "Someone"}</strong> · {when(c.createdAt)}</div>
                  <p className="whitespace-pre-wrap">{c.body}</p>
                </div>
              ))}
            </div>
            <ActionForm action={commentAction.bind(null, id)} submit="Post comment" resetOnOk>
              <Field label="Add a comment" hint={`Type @ and a name to notify them: ${people.slice(0, 3).map((p) => `@${p.name}`).join(", ")}`}><textarea className="input" name="body" rows={3} maxLength={2000} required /></Field>
            </ActionForm>
          </Card>
        </div>

        <div className="grid content-start gap-5">
          <Card>
            <h2 className="h-section mb-3">Details</h2>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="dim">Client</dt><dd><Link className="hover:underline" href={`/app/clients/${t.client.id}`}>{t.client.name}</Link></dd>
              <dt className="dim">Due</dt><dd>{fmtDate(t.dueDate)}</dd>
              <dt className="dim">Owner</dt><dd>{t.assignee?.name ?? "Unassigned"}</dd>
              {t.budgetMinutes != null && <><dt className="dim">Budget</dt><dd>{(t.budgetMinutes / 60).toFixed(t.budgetMinutes % 60 ? 1 : 0)} h</dd></>}
              {link && <><dt className="dim">Linked to</dt><dd>{link.href ? <Link className="underline" href={link.href}>{link.text}</Link> : link.text}</dd></>}
              {t.period && <><dt className="dim">Period</dt><dd>{t.period}</dd></>}
              <dt className="dim">Created</dt><dd>{fmtDate(t.createdAt)}{t.createdById ? ` by ${name.get(t.createdById) ?? "someone"}` : ""}</dd>
            </dl>
            {t.description && <p className="dim mt-3 whitespace-pre-wrap text-sm">{t.description}</p>}
            <form action={reassignAction.bind(null, id)} className="mt-4 flex flex-wrap items-end gap-2">
              <label className="field"><span>Reassign to</span>
                <select className="input" name="assigneeId" defaultValue={t.assigneeId ?? ""}><option value="">Nobody</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
              </label>
              <button className="btn btn-sm" type="submit">Reassign</button>
            </form>
          </Card>

          <TaskTime ctx={ctx} task={t} />

          <Card>
            <h2 className="h-section mb-3">Files</h2>
            {t.attachments.length === 0 && <p className="dim mb-3 text-sm">Attach the challan, the acknowledgement or working files.</p>}
            <ul className="mb-4 grid gap-2">
              {t.attachments.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-2 text-sm">
                  <Badge tone={a.kind === "CHALLAN" || a.kind === "ACKNOWLEDGEMENT" ? "blue" : "dim"}>{KIND_LABEL[a.kind as keyof typeof KIND_LABEL] ?? a.kind}</Badge>
                  <span className="min-w-0 flex-1 truncate">{a.fileName} <span className="faint text-xs">{kb(a.size)} · {fmtDate(a.createdAt)}</span></span>
                  <a className="btn btn-sm" href={`/api/tasks/${id}/files/${a.id}`} target="_blank" rel="noreferrer">Open</a>
                  <a className="btn btn-sm" href={`/api/tasks/${id}/files/${a.id}?download=1`}>Download</a>
                  <form action={removeAttachmentAction.bind(null, id, a.id)}><button className="faint text-xs hover:underline" type="submit" aria-label={`Remove ${a.fileName}`}>Remove</button></form>
                </li>
              ))}
            </ul>
            <ActionForm action={attachAction.bind(null, id)} submit="Attach" resetOnOk encType="multipart/form-data">
              <Field label="File" hint={FILE_TYPES_HELP}><input className="input" type="file" name="file" required accept=".pdf,.png,.jpg,.jpeg,.docx,.doc,.xlsx,.xls,.csv" /></Field>
              <Field label="What is it"><select className="input" name="kind" defaultValue={generated ? "CHALLAN" : "WORKING"}>{ATTACHMENT_KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</select></Field>
            </ActionForm>
          </Card>

          <Card>
            <h2 className="h-section mb-3">Edit</h2>
            <ActionForm action={updateTaskAction.bind(null, id)} submit="Save changes">
              {generated ? <p className="dim text-sm">This filing comes from the compliance calendar, so its title, date and repeat follow the rules. You can change the notes, budget and link.</p> : (
                <>
                  <Field label="Title"><input className="input" name="title" defaultValue={t.title} required maxLength={160} /></Field>
                  <Field label="Due date"><input className="input" type="date" name="dueDate" defaultValue={isoDate(t.dueDate)} required /></Field>
                  {!t.parentId && <Field label="Repeats"><select className="input" name="recurrence" defaultValue={t.recurrence ?? ""}><option value="">Does not repeat</option>{RECURRENCES.map((r) => <option key={r} value={r}>{RECURRENCE_LABEL[r]}</option>)}</select></Field>}
                </>
              )}
              <Field label="Details"><textarea className="input" name="description" rows={3} defaultValue={t.description ?? ""} maxLength={4000} /></Field>
              <Field label="Budget hours"><input className="input" name="budgetHours" inputMode="decimal" defaultValue={t.budgetMinutes ? String(t.budgetMinutes / 60) : ""} /></Field>
              <Field label="Linked to" hint="Open this task from that record's page later">
                <select className="input" name="link" defaultValue={currentLink}>
                  <option value="">Nothing</option>
                  {invoices.length > 0 && <optgroup label={`${LINK_LABEL.INVOICE}s`}>{invoices.map((r) => <option key={r.id} value={`INVOICE:${r.id}`}>{r.number}</option>)}</optgroup>}
                  {employees.length > 0 && <optgroup label={`${LINK_LABEL.EMPLOYEE}s`}>{employees.map((r) => <option key={r.id} value={`EMPLOYEE:${r.id}`}>{r.name}</option>)}</optgroup>}
                  {requisitions.length > 0 && <optgroup label={`${LINK_LABEL.REQUISITION}s`}>{requisitions.map((r) => <option key={r.id} value={`REQUISITION:${r.id}`}>{r.title}</option>)}</optgroup>}
                </select>
              </Field>
            </ActionForm>
          </Card>

          {!generated && (
            <Card>
              <h2 className="h-section mb-2">Delete</h2>
              <p className="dim mb-3 text-sm">Removes the task, its comments, checklist, sub-tasks and files. This cannot be undone.</p>
              <form action={deleteTaskAction.bind(null, id)}><button className="btn btn-sm btn-danger" type="submit">Delete task</button></form>
            </Card>
          )}
          {can(ctx.role, "tasks.bulk") && <ButtonLink href="/app/tasks/workload">See everyone&apos;s workload</ButtonLink>}
        </div>
      </div>
      <div className="mt-6"><ActivityTimeline ctx={ctx} entity="Task" id={t.id} /></div>
    </>
  );
}
