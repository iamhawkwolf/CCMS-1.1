import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { moduleOn } from "@/lib/hr/gate";
import { STATUS_LABEL } from "@/lib/hr/employee";
import { EXIT_KIND_LABEL, INTERVIEW_QUESTIONS, REASON_LIST, exitStage, readInterview } from "@/lib/hr/exit";
import { currentExit, readLetters } from "@/lib/hr/exit-service";
import { employeeFor } from "@/lib/hr/service";
import { isoDate } from "@/lib/hr/dates";
import { checklistProgress } from "@/lib/hr/onboarding";
import { istToday } from "@/lib/time";
import { ActionForm } from "@/components/action-form";
import { ExitFields } from "@/components/exit-fields";
import { ModuleOff } from "@/components/people-tabs";
import { STATUS_TONE } from "@/components/status-tone";
import { Badge, Card, DueBadge, Field, Meter, Notice, PageHeader, fmtDate } from "@/components/ui";
import { addExitItemAction, completeExitAction, makeLetterAction, removeExitItemAction, saveInterviewAction, startExitAction, toggleExitItemAction, updateExitAction, withdrawExitAction } from "../../../exits/actions";

export const metadata: Metadata = { title: "Exit" };

export default async function EmployeeExit({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff();
  const { id } = await params;
  const e = await employeeFor(db, ctx, id);
  if (!e) notFound();
  if (!(await moduleOn(ctx, "exit", e.clientId))) return <ModuleOff name="Exit and full and final" />;
  const canManage = can(ctx.role, "employees.manage");
  const today = istToday(new Date());
  const c = await currentExit(db, ctx, id);
  const items = c ? await db.checklistItem.findMany({ where: { employeeId: id, scope: { in: ["EXIT_HANDOVER", "EXIT_ASSET"] } }, orderBy: [{ sortOrder: "asc" }, { dueOn: "asc" }] }) : [];
  const handover = items.filter((i) => i.scope === "EXIT_HANDOVER"), assets = items.filter((i) => i.scope === "EXIT_ASSET");
  const letters = c ? readLetters(c.letters) : [];
  const open = c?.state === "OPEN";
  const interview = c ? readInterview(c.interview) : null;
  const stage = c ? exitStage(c.lastWorkingOn, today) : null;

  return (
    <>
      <PageHeader eyebrow={`${e.client.name} · Exit`} title={e.name} back="/app/exits">
        <Badge tone={STATUS_TONE[e.status]}>{STATUS_LABEL[e.status]}</Badge>
        <Link className="btn btn-sm" href={`/app/employees/${id}`}>Staff record</Link>
      </PageHeader>

      {!c ? (
        <Card>
          <h2 className="h-section mb-1">Log an exit</h2>
          <p className="dim mb-3 text-sm">Marks {e.name} as on notice and sets up the handover list, the asset list and the full and final worksheet.</p>
          {canManage && e.status !== "EXITED" ? (
            <ActionForm action={startExitAction.bind(null, id)} submit="Log the exit">
              <ExitFields today={isoDate(today)} />
            </ActionForm>
          ) : <p className="faint text-sm">{e.status === "EXITED" ? "This person has left and no exit record was kept." : "You can view but not change exits."}</p>}
        </Card>
      ) : (
        <div className="grid gap-5 xl:grid-cols-[3fr_2fr]">
          <div className="grid content-start gap-5">
            <Card>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <h2 className="h-section">{EXIT_KIND_LABEL[c.kind].split(" (")[0]}</h2>
                {open && stage ? <Badge tone={stage.tone}>{stage.label}</Badge> : <Badge tone="green">Completed {fmtDate(c.completedAt)}</Badge>}
              </div>
              <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
                <div><dt className="faint text-xs">Notice given</dt><dd>{fmtDate(c.noticeGivenOn)}</dd></div>
                <div><dt className="faint text-xs">Last working day</dt><dd>{fmtDate(c.lastWorkingOn)}</dd></div>
                <div><dt className="faint text-xs">Notice period</dt><dd>{c.noticeDays} days</dd></div>
                <div><dt className="faint text-xs">Reason</dt><dd>{c.reasonCategory ? `${c.reasonCategory}: ` : ""}{c.reason}</dd></div>
              </dl>
              {open && canManage && (
                <details className="mt-4"><summary className="btn btn-sm">Change dates or reason</summary>
                  <ActionForm action={updateExitAction.bind(null, c.id, id)} submit="Save" className="mt-3 grid gap-3">
                    <ExitFields today={isoDate(today)} v={c} />
                  </ActionForm>
                </details>
              )}
              {open && canManage && (
                <form className="mt-3" action={withdrawExitAction.bind(null, c.id, id)}>
                  <button className="faint text-xs underline" type="submit">The person is staying: withdraw this exit</button>
                </form>
              )}
            </Card>

            <ChecklistCard title="Handover" rows={handover} today={today} canManage={canManage && open} employeeId={id} scope="EXIT_HANDOVER" />
            <ChecklistCard title="Company property and dues" rows={assets} today={today} canManage={canManage && open} employeeId={id} scope="EXIT_ASSET" />

            <Card>
              <h2 className="h-section mb-1">Exit interview</h2>
              <p className="dim mb-3 text-sm">{c.interviewedOn ? `Recorded on ${fmtDate(c.interviewedOn)}.` : "Talk to the person, then note the answers here. The reasons feed the attrition numbers."}</p>
              {!canManage && interview && (
                <dl className="grid gap-2 text-sm">{INTERVIEW_QUESTIONS.filter((q) => interview[q.key]).map((q) => <div key={q.key}><dt className="faint text-xs">{q.label}</dt><dd>{interview[q.key]}</dd></div>)}</dl>
              )}
              {canManage && c.state !== "WITHDRAWN" && (
                <ActionForm action={saveInterviewAction.bind(null, c.id, id)} submit="Save interview" className="grid gap-3">
                  {INTERVIEW_QUESTIONS.map((q) => (
                    <Field key={q.key} label={q.label}>
                      {q.kind === "text" ? <textarea className="input" name={q.key} rows={2} maxLength={800} defaultValue={interview?.[q.key] ?? ""} />
                        : q.kind === "rating" ? <select className="input" name={q.key} defaultValue={interview?.[q.key] ?? ""}><option value="">Not asked</option>{[1, 2, 3, 4, 5].map((n) => <option key={n}>{n}</option>)}</select>
                        : q.kind === "yesno" ? <select className="input" name={q.key} defaultValue={interview?.[q.key] ?? ""}><option value="">Not asked</option><option value="yes">Yes</option><option value="maybe">Maybe</option><option value="no">No</option></select>
                        : <select className="input" name={q.key} defaultValue={interview?.[q.key] ?? c.reasonCategory ?? ""}><option value="">Not asked</option>{REASON_LIST.map((r) => <option key={r}>{r}</option>)}</select>}
                    </Field>
                  ))}
                </ActionForm>
              )}
            </Card>
          </div>

          <div className="grid content-start gap-5">
            <Card>
              <h2 className="h-section mb-1">Full and final</h2>
              <p className="dim mb-2 text-sm">{c.fnf ? (c.fnf.status === "APPROVED" ? `Approved on ${fmtDate(c.fnf.approvedAt)}.` : "A draft worksheet is saved.") : "No worksheet yet."}</p>
              {c.fnf && <p className="mb-3 text-sm">Net to the employee: <strong>{c.fnf.net < 0 ? `−₹${Math.abs(c.fnf.net).toLocaleString("en-IN")} (the person owes this)` : `₹${c.fnf.net.toLocaleString("en-IN")}`}</strong></p>}
              <Link className="btn btn-sm btn-primary" href={`/app/employees/${id}/exit/fnf`}>{c.fnf ? "Open the worksheet" : "Start the worksheet"}</Link>
            </Card>

            <Card>
              <h2 className="h-section mb-1">Letters</h2>
              <p className="dim mb-3 text-sm">Made from your relieving and experience letter templates, with the staff record and these dates filled in. Check each one before it goes out.</p>
              {letters.length > 0 && (
                <ul className="mb-3 grid gap-1 text-sm">
                  {letters.map((l, n) => (
                    <li key={n} className="flex flex-wrap items-center justify-between gap-2"><span>{l.kind === "RELIEVING" ? "Relieving letter" : "Experience letter"} <span className="faint text-xs">{fmtDate(new Date(l.madeAt))}</span></span><Link className="underline" href={`/app/documents/${l.docId}`}>Open</Link></li>
                  ))}
                </ul>
              )}
              {canManage && c.state !== "WITHDRAWN" && (["RELIEVING", "EXPERIENCE"] as const).map((k) => (
                <ActionForm key={k} action={makeLetterAction.bind(null, c.id, id, k)} submit={k === "RELIEVING" ? "Make relieving letter" : "Make experience letter"} small className="mb-2 flex flex-wrap items-end gap-2">
                  <Field label="Reference no. (optional)"><input className="input" name="refNo" maxLength={40} /></Field>
                </ActionForm>
              ))}
            </Card>

            {open && canManage && (
              <Card>
                <h2 className="h-section mb-1">Complete the exit</h2>
                <p className="dim mb-3 text-sm">Marks {e.name} as exited and archives the record. Open leave requests and links are closed. Documents and history are kept.</p>
                {c.lastWorkingOn.getTime() > today.getTime() && <Notice>Available from the last working day ({fmtDate(c.lastWorkingOn)}).</Notice>}
                <ActionForm action={completeExitAction.bind(null, c.id, id)} submit="Complete the exit">
                  {c.fnf?.status !== "APPROVED" && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="withoutFnf" /> Complete without an approved full and final sheet</label>}
                </ActionForm>
              </Card>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function ChecklistCard({ title, rows, today, canManage, employeeId, scope }: { title: string; rows: Array<{ id: string; title: string; owner: string; dueOn: Date | null; doneAt: Date | null }>; today: Date; canManage: boolean; employeeId: string; scope: "EXIT_HANDOVER" | "EXIT_ASSET" }) {
  const pr = checklistProgress(rows, today);
  return (
    <Card>
      <h2 className="h-section mb-3">{title}</h2>
      {rows.length === 0 ? <p className="faint text-sm">Nothing listed.</p> : (
        <>
          <Meter label={`${pr.done} of ${pr.total} done`} value={pr.percent} tone={pr.overdue ? "red" : "blue"} />
          <ul className="mt-3 grid gap-1.5">
            {rows.map((i) => (
              <li key={i.id} className="glass-flat flex flex-wrap items-center justify-between gap-2 p-2.5 text-sm">
                <form action={toggleExitItemAction.bind(null, i.id, employeeId, !i.doneAt)} className="flex items-center gap-2">
                  <button type="submit" disabled={!canManage} className="btn btn-sm" aria-label={i.doneAt ? `Mark not done: ${i.title}` : `Mark done: ${i.title}`}>{i.doneAt ? "✓" : "○"}</button>
                  <span className={i.doneAt ? "faint line-through" : ""}>{i.title}</span>
                </form>
                <span className="flex items-center gap-2"><span className="faint text-xs">{i.owner}</span>{i.dueOn && <DueBadge due={i.dueOn} done={!!i.doneAt} />}{canManage && <form action={removeExitItemAction.bind(null, i.id, employeeId)}><button className="faint text-xs underline" type="submit">Remove</button></form>}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {canManage && (
        <details className="mt-3"><summary className="btn btn-sm">Add an item</summary>
          <ActionForm action={addExitItemAction.bind(null, employeeId, scope)} submit="Add" resetOnOk className="mt-3 grid gap-3 sm:grid-cols-3">
            <Field label="Item"><input className="input" name="title" required maxLength={120} /></Field>
            <Field label="Who"><input className="input" name="owner" defaultValue="HR consultant" maxLength={60} /></Field>
            <Field label="Due on"><input className="input" type="date" name="dueOn" /></Field>
          </ActionForm>
        </details>
      )}
    </Card>
  );
}
