import type { Metadata } from "next";
import { ActivityTimeline } from "@/components/activity-timeline";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { audit } from "@/lib/audit";
import { formatInr } from "@/lib/docs/format";
import { moduleOn } from "@/lib/hr/gate";
import { STATUS_LABEL } from "@/lib/hr/employee";
import { ctcChange } from "@/lib/hr/jobs";
import { employeeFor, kycView } from "@/lib/hr/service";
import { isoDate } from "@/lib/hr/dates";
import { ActionForm } from "@/components/action-form";
import { LinkedTasks } from "@/components/linked-tasks";
import { EmployeeFields } from "@/components/employee-fields";
import { ModuleOff } from "@/components/people-tabs";
import { VaultUpload } from "@/components/vault-upload";
import { CATEGORY_LABEL } from "@/lib/vault/rules";
import { staffDocWhere } from "@/lib/vault/service";
import { uploadDocAction } from "../../vault/actions";
import { Badge, Card, Field, PageHeader, fmtDate } from "@/components/ui";
import { STATUS_TONE } from "@/components/status-tone";
import { addJobChangeAction, addNoteAction, removeNoteAction, revealKycAction, saveKycAction, setStatusAction, updateEmployeeAction } from "../actions";

export const metadata: Metadata = { title: "Employee" };

const rupees = (n: number | null): string => (n === null ? "" : formatInr(String(n)));

export default async function EmployeePage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff();
  const { id } = await params;
  const e = await employeeFor(db, ctx, id);
  if (!e) notFound();
  if (!(await moduleOn(ctx, "staff_profiles", e.clientId))) return <ModuleOff name="Staff profiles" />;
  const canManage = can(ctx.role, "employees.manage");
  const canSalary = can(ctx.role, "employees.salary");
  const canReveal = can(ctx.role, "employees.reveal");

  const vaultOn = await moduleOn(ctx, "document_vault", e.clientId);
  const onboardingOn = await moduleOn(ctx, "onboarding", e.clientId);
  const leaveOn = await moduleOn(ctx, "leave", e.clientId);
  const exitOn = await moduleOn(ctx, "exit", e.clientId);
  const [history, notes, colleagues, writers, docs] = await Promise.all([
    db.employeeJob.findMany({ where: { employeeId: id }, orderBy: { effectiveFrom: "desc" } }),
    db.employeeNote.findMany({ where: { employeeId: id }, orderBy: { createdAt: "desc" }, take: 50 }),
    db.employee.findMany({ where: { clientId: e.clientId, id: { not: id }, status: { not: "EXITED" } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.user.findMany({ where: { consultancyId: ctx.consultancyId }, select: { id: true, name: true } }),
    vaultOn ? db.vaultDoc.findMany({ where: staffDocWhere(ctx, { employeeId: id, deletedAt: null }), orderBy: { updatedAt: "desc" }, take: 50, select: { id: true, title: true, category: true, expiresOn: true, currentVersion: true } }) : Promise.resolve([]),
  ]);
  const who = new Map(writers.map((u) => [u.id, u.name]));
  const people = new Map([...colleagues.map((c) => [c.id, c.name] as const)]);
  const kyc = kycView(e);
  // Every time pay or ID numbers are put on a screen, it is written to the audit log (who, when, which person).
  await audit(ctx.consultancyId, ctx.userId, "employee.view_sensitive", "Employee", id, { pay: canSalary, ids: true });

  const noteLine = (n: { id: string; body: string; createdAt: Date; createdById: string | null }) => (
    <li key={n.id} className="glass-flat p-3 text-sm">
      <div className="whitespace-pre-line">{n.body}</div>
      <div className="faint mt-1 flex items-center justify-between text-xs"><span>{who.get(n.createdById ?? "") ?? "Someone"} · {fmtDate(n.createdAt)}</span>{canManage && <form action={removeNoteAction.bind(null, n.id)}><button className="underline" type="submit">Delete</button></form>}</div>
    </li>
  );

  return (
    <>
      <PageHeader eyebrow={`${e.client.name}${e.empCode ? ` · ${e.empCode}` : ""}`} title={e.name} back="/app/employees">
        <Badge tone={STATUS_TONE[e.status]}>{STATUS_LABEL[e.status]}</Badge>
        {onboardingOn && <Link className="btn btn-sm" href={`/app/employees/${id}/onboarding`}>Onboarding</Link>}
        {leaveOn && <Link className="btn btn-sm" href={`/app/employees/${id}/leave`}>Leave</Link>}
        {exitOn && <Link className="btn btn-sm" href={`/app/employees/${id}/exit`}>{e.status === "ON_NOTICE" || e.status === "EXITED" ? "Exit" : "Log an exit"}</Link>}
      </PageHeader>

      <div className="grid gap-5 xl:grid-cols-[3fr_2fr]">
        <div className="grid content-start gap-5">
          <Card>
            <h2 className="h-section mb-3">Details</h2>
            <dl className="dim mb-4 grid gap-1 text-sm sm:grid-cols-2">
              <div>Designation: <strong>{e.designation ?? "-"}</strong></div>
              <div>Department: <strong>{e.department ?? "-"}</strong></div>
              <div>Reports to: <strong>{e.managerId ? (people.get(e.managerId) ?? "-") : "-"}</strong></div>
              <div>Joined: <strong>{fmtDate(e.joinedOn)}</strong></div>
              <div>Probation ends: <strong>{fmtDate(e.probationEndsOn)}</strong></div>
              <div>Notice period: <strong>{e.noticeDays !== null ? `${e.noticeDays} days` : "-"}</strong></div>
            </dl>
            {canManage ? (
              <ActionForm action={updateEmployeeAction.bind(null, id)} submit="Save details">
                <EmployeeFields withJob={false} v={{ ...e, joinedOn: e.joinedOn, annualCtc: null }} />
                <p className="faint text-xs">Designation, department, manager and pay change through the job history below, so the old values are kept.</p>
              </ActionForm>
            ) : (
              <p className="faint text-sm">Only staff who manage this client can edit.</p>
            )}
          </Card>

          {vaultOn && (
            <Card>
              <h2 className="h-section mb-3">Documents</h2>
              {docs.length === 0 ? <p className="faint mb-3 text-sm">No documents yet.</p> : (
                <ul className="mb-4 grid gap-1.5 text-sm">
                  {docs.map((d) => <li key={d.id} className="flex flex-wrap items-center justify-between gap-2"><Link href={`/app/vault/${d.id}`} className="font-semibold">{d.title}</Link><span className="faint text-xs">{CATEGORY_LABEL[d.category]} · v{d.currentVersion}{d.expiresOn ? ` · expires ${fmtDate(d.expiresOn)}` : ""}</span></li>)}
                </ul>
              )}
              {canManage && <details><summary className="btn btn-sm">Upload a document</summary><div className="mt-3"><VaultUpload action={uploadDocAction.bind(null, e.clientId, id)} fixedEmployee defaultCategory="ID" /></div></details>}
            </Card>
          )}

          <Card>
            <h2 className="h-section mb-1">Job history</h2>
            <p className="dim mb-3 text-sm">Each change keeps its start date. The current designation, department, manager{canSalary ? " and pay" : ""} follow the latest change that has started.</p>
            {history.length === 0 ? <p className="faint text-sm">No changes recorded yet.</p> : (
              <table className="table mb-4">
                <thead><tr><th>From</th><th>Designation</th><th>Department</th><th>Manager</th>{canSalary && <th>CTC</th>}<th>Note</th></tr></thead>
                <tbody>
                  {history.map((h, i) => {
                    const older = history.slice(i + 1).find((x) => x.annualCtc !== null)?.annualCtc ?? null;
                    return (
                      <tr key={h.id}>
                        <td>{fmtDate(h.effectiveFrom)}</td><td>{h.designation ?? ""}</td><td>{h.department ?? ""}</td><td>{h.managerId ? (people.get(h.managerId) ?? "") : ""}</td>
                        {canSalary && <td>{rupees(h.annualCtc)} {h.annualCtc !== null && ctcChange(older, h.annualCtc) && <span className="faint">{ctcChange(older, h.annualCtc)}</span>}</td>}
                        <td>{h.note ?? ""}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            {canManage && (
              <ActionForm action={addJobChangeAction.bind(null, id)} submit="Record change" resetOnOk>
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="Starts on"><input className="input" name="effectiveFrom" type="date" required defaultValue={isoDate(new Date())} /></Field>
                  <Field label="New designation"><input className="input" name="designation" /></Field>
                  <Field label="New department"><input className="input" name="department" /></Field>
                  <Field label="New manager"><select className="input" name="managerId" defaultValue=""><option value="">No change</option>{colleagues.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
                  {canSalary && <Field label="New annual CTC (₹)"><input className="input" name="annualCtc" inputMode="numeric" /></Field>}
                  <Field label="Note"><input className="input" name="note" placeholder="Promotion, annual increment…" /></Field>
                </div>
              </ActionForm>
            )}
          </Card>
        </div>

        <div className="grid content-start gap-5">
          <Card>
            <h2 className="h-section mb-2">Status</h2>
            {e.status === "ONBOARDING" || e.status === "ACTIVE" ? (
              canManage ? (
                <ActionForm action={setStatusAction.bind(null, id)} submit="Change" className="flex flex-wrap items-center gap-2">
                  <select className="input" style={{ maxWidth: "12rem" }} name="status" defaultValue={e.status} aria-label="Status"><option value="ONBOARDING">Onboarding</option><option value="ACTIVE">Active</option></select>
                </ActionForm>
              ) : <p className="dim text-sm">{STATUS_LABEL[e.status]}</p>
            ) : <p className="dim text-sm">{STATUS_LABEL[e.status]}. This follows their exit.{e.exitedOn ? ` Left on ${fmtDate(e.exitedOn)}.` : ""}</p>}
          </Card>

          {canSalary && (
            <Card>
              <h2 className="h-section mb-1">Pay</h2>
              <div className="num text-2xl">{e.annualCtc !== null ? rupees(e.annualCtc) : "Not set"}</div>
              <p className="faint mt-1 text-xs">Annual CTC. Visible to admins only; every view is logged. Change it from the job history.</p>
            </Card>
          )}

          <Card>
            <h2 className="h-section mb-1">ID numbers</h2>
            <p className="faint mb-3 text-xs">PAN, Aadhaar and bank account are stored encrypted and shown with only the last four characters.{canReveal ? " As an admin you can show a full number; each time is logged." : ""}</p>
            {kyc.unreadable && <p role="alert" className="badge b-red mb-3" style={{ textTransform: "none" }}>A stored number cannot be read. ENCRYPTION_KEY may be missing or changed on this server.</p>}
            <dl className="mb-4 grid gap-1.5 text-sm">
              {([["PAN", "pan", kyc.pan], ["Aadhaar", "aadhaar", kyc.aadhaar], ["Bank account", "bank", kyc.bank]] as const).map(([label, field, masked]) => (
                <div key={field} className="flex flex-wrap items-center justify-between gap-2">
                  <dt className="dim">{label}</dt>
                  <dd className="flex items-center gap-2"><span className="font-mono">{masked ?? "-"}</span>{canReveal && masked && !kyc.unreadable && (
                    <ActionForm action={revealKycAction.bind(null, id, field)} submit="Show" small className="flex items-center gap-2" />
                  )}</dd>
                </div>
              ))}
              <div className="flex justify-between gap-2"><dt className="dim">Bank, IFSC</dt><dd>{[kyc.bankName, kyc.ifsc].filter(Boolean).join(", ") || "-"}</dd></div>
              <div className="flex justify-between gap-2"><dt className="dim">UAN</dt><dd className="font-mono">{kyc.uan ?? "-"}</dd></div>
              <div className="flex justify-between gap-2"><dt className="dim">ESI number</dt><dd className="font-mono">{kyc.esi ?? "-"}</dd></div>
            </dl>
            {canManage && (
              <ActionForm action={saveKycAction.bind(null, id)} submit="Save ID numbers">
                <p className="faint text-xs">Leave a box empty to keep what is stored. Aadhaar can be the full 12 digits or just the last 4.</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="PAN"><input className="input" name="pan" autoComplete="off" placeholder="ABCDE1234F" /></Field>
                  <Field label="Aadhaar"><input className="input" name="aadhaar" autoComplete="off" inputMode="numeric" /></Field>
                  <Field label="Bank account no."><input className="input" name="bank" autoComplete="off" inputMode="numeric" /></Field>
                  <Field label="IFSC"><input className="input" name="ifsc" autoComplete="off" placeholder="HDFC0001234" /></Field>
                  <Field label="Bank name"><input className="input" name="bankName" autoComplete="off" /></Field>
                  <Field label="UAN"><input className="input" name="uan" autoComplete="off" inputMode="numeric" /></Field>
                  <Field label="ESI number"><input className="input" name="esi" autoComplete="off" inputMode="numeric" /></Field>
                </div>
                <fieldset className="text-sm"><legend className="faint mb-1 text-xs">Remove a stored value</legend>
                  <div className="flex flex-wrap gap-3">{(["pan", "aadhaar", "bank", "ifsc", "uan", "esi"] as const).map((k) => <label key={k} className="flex items-center gap-1.5"><input type="checkbox" name="clear" value={k} /> {k.toUpperCase()}</label>)}</div>
                </fieldset>
              </ActionForm>
            )}
          </Card>

          <Card>
            <h2 className="h-section mb-3">Notes</h2>
            {canManage && (
              <ActionForm action={addNoteAction.bind(null, id)} submit="Add note" resetOnOk className="mb-4 grid gap-2">
                <textarea className="input" name="body" rows={3} placeholder="Something the next person should know" aria-label="Note" />
              </ActionForm>
            )}
            {notes.length === 0 ? <p className="faint text-sm">No notes yet.</p> : <ul className="grid gap-2">{notes.map(noteLine)}</ul>}
          </Card>

          <Link className="faint text-xs underline" href={`/app/clients/${e.clientId}`}>Open {e.client.name}</Link>
        </div>
      </div>
      <LinkedTasks ctx={ctx} type="EMPLOYEE" id={id} clientId={e.clientId} />
      <div className="mt-6"><ActivityTimeline ctx={ctx} entity="Employee" id={id} /></div>
    </>
  );
}
