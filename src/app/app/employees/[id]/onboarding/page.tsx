import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { moduleOn } from "@/lib/hr/gate";
import { STATUS_LABEL } from "@/lib/hr/employee";
import { BGV_KINDS, BGV_LABEL, CAT_LABEL, CHECKLIST_CATS, REQUEST_CHOICES, REQUEST_DAY_CHOICES, bgvSummary, checklistProgress, requestStatus } from "@/lib/hr/onboarding";
import { requestsFor } from "@/lib/hr/onboarding-service";
import { employeeFor } from "@/lib/hr/service";
import { isoDate } from "@/lib/hr/dates";
import { istToday } from "@/lib/time";
import { FILE_TYPES_HELP } from "@/lib/vault/rules";
import { ActionForm } from "@/components/action-form";
import { ModuleOff } from "@/components/people-tabs";
import { STATUS_TONE } from "@/components/status-tone";
import { Badge, Card, DueBadge, Field, Meter, PageHeader, fmtDate } from "@/components/ui";
import { addItemAction, completeOnboardingAction, createRequestAction, deleteBgvAction, removeItemAction, resendRequestAction, saveBgvAction, sendWelcomeAction, startOnboardingAction, toggleItemAction, withdrawRequestAction } from "../../../onboarding/actions";

export const metadata: Metadata = { title: "Onboarding" };

const BGV_TONE = { REQUESTED: "dim", IN_PROGRESS: "blue", CLEAR: "green", DISCREPANCY: "red" } as const;

export default async function EmployeeOnboarding({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff();
  const { id } = await params;
  const e = await employeeFor(db, ctx, id);
  if (!e) notFound();
  if (!(await moduleOn(ctx, "onboarding", e.clientId))) return <ModuleOff name="Onboarding" />;
  const canManage = can(ctx.role, "employees.manage");
  const today = istToday(new Date());
  const [onboarding, items, requests, checks] = await Promise.all([
    db.onboarding.findUnique({ where: { employeeId: id } }),
    db.checklistItem.findMany({ where: { employeeId: id, scope: "ONBOARDING" }, orderBy: [{ sortOrder: "asc" }, { dueOn: "asc" }] }),
    requestsFor(db, id),
    db.bgvCheck.findMany({ where: { employeeId: id }, orderBy: { createdAt: "desc" } }),
  ]);
  const pr = checklistProgress(items, today);
  const bgv = bgvSummary(checks);
  const open = requests.find((r) => !r.completedAt && !r.revokedAt && r.expiresAt > new Date());
  const reports = await db.vaultDoc.findMany({ where: { id: { in: checks.map((c) => c.reportDocId).filter((x): x is string => !!x) }, consultancyId: ctx.consultancyId, deletedAt: null }, select: { id: true } });
  const reportOk = new Set(reports.map((r) => r.id));
  const byCat = CHECKLIST_CATS.map((c) => ({ cat: c, rows: items.filter((i) => i.category === c) })).filter((g) => g.rows.length);

  return (
    <>
      <PageHeader eyebrow={`${e.client.name} · Onboarding`} title={e.name} back="/app/onboarding">
        <Badge tone={STATUS_TONE[e.status]}>{STATUS_LABEL[e.status]}</Badge>
        <Link className="btn btn-sm" href={`/app/employees/${id}`}>Staff record</Link>
      </PageHeader>

      {!onboarding ? (
        <Card>
          <p className="dim mb-3 text-sm">Onboarding has not been started for {e.name}. Starting it sets up the joining checklist for {e.client.name}{e.joinedOn ? `, with due dates from the joining date (${fmtDate(e.joinedOn)})` : ""}.</p>
          {!e.joinedOn && <p className="faint mb-3 text-xs">No joining date is set yet, so tasks will have no due dates. Set it on the staff record first if you want them.</p>}
          {canManage && <form action={startOnboardingAction.bind(null, id)}><button className="btn btn-primary" type="submit">Start onboarding</button></form>}
        </Card>
      ) : (
        <div className="grid gap-5 xl:grid-cols-[3fr_2fr]">
          <div className="grid content-start gap-5">
            <Card>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <h2 className="h-section">Joining checklist</h2>
                <span className="faint text-xs">Joining {fmtDate(e.joinedOn)}</span>
              </div>
              <Meter label={`${pr.done} of ${pr.total} done`} value={pr.percent} tone={pr.overdue ? "red" : "blue"} />
              {pr.overdue > 0 && <p className="mt-2 text-sm"><Badge tone="red">{pr.overdue} overdue</Badge></p>}
              <div className="mt-4 grid gap-4">
                {byCat.map((g) => (
                  <div key={g.cat}>
                    <div className="eyebrow mb-1">{CAT_LABEL[g.cat]}</div>
                    <ul className="grid gap-1.5">
                      {g.rows.map((i) => (
                        <li key={i.id} className="glass-flat flex flex-wrap items-center justify-between gap-2 p-2.5 text-sm">
                          <form action={toggleItemAction.bind(null, i.id, !i.doneAt)} className="flex items-center gap-2">
                            <button type="submit" disabled={!canManage} className="btn btn-sm" aria-label={i.doneAt ? `Mark not done: ${i.title}` : `Mark done: ${i.title}`}>{i.doneAt ? "✓" : "○"}</button>
                            <span className={i.doneAt ? "faint line-through" : ""}>{i.title}</span>
                          </form>
                          <span className="flex items-center gap-2"><span className="faint text-xs">{i.owner}</span>{i.dueOn && <DueBadge due={i.dueOn} done={!!i.doneAt} />}{i.doneAt && <span className="faint text-xs">{fmtDate(i.doneAt)}</span>}{canManage && <form action={removeItemAction.bind(null, i.id)}><button className="faint text-xs underline" type="submit">Remove</button></form>}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
              {canManage && (
                <details className="mt-4"><summary className="btn btn-sm">Add a task</summary>
                  <ActionForm action={addItemAction.bind(null, id)} submit="Add task" resetOnOk className="mt-3 grid gap-3">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="Task"><input className="input" name="title" required maxLength={120} /></Field>
                      <Field label="Category"><select className="input" name="category" defaultValue="OTHER">{CHECKLIST_CATS.map((c) => <option key={c} value={c}>{CAT_LABEL[c]}</option>)}</select></Field>
                      <Field label="Who does it"><input className="input" name="owner" defaultValue="HR consultant" maxLength={60} /></Field>
                      <Field label="Due on"><input className="input" type="date" name="dueOn" /></Field>
                    </div>
                  </ActionForm>
                </details>
              )}
              {canManage && !onboarding.completedAt && (
                <form className="mt-4" action={completeOnboardingAction.bind(null, id)}>
                  <button className="btn btn-sm btn-primary" type="submit">Finish onboarding{pr.done < pr.total ? ` (${pr.total - pr.done} tasks still open)` : ""}</button>
                  <p className="faint mt-1 text-xs">Marks {e.name} as Active. Open tasks stay on record.</p>
                </form>
              )}
              {onboarding.completedAt && <p className="faint mt-4 text-xs">Onboarding finished on {fmtDate(onboarding.completedAt)}.</p>}
            </Card>

            <Card>
              <h2 className="h-section mb-1">Background checks</h2>
              <p className="dim mb-3 text-sm">Track each check done by an outside vendor. {bgv.total === 0 ? "None recorded yet." : bgv.verdict === "clear" ? "All checks are clear." : bgv.verdict === "discrepancy" ? "A discrepancy was found: speak to the client before confirming." : `${bgv.open} still open.`}</p>
              {checks.length > 0 && (
                <ul className="mb-4 grid gap-2">
                  {checks.map((c) => (
                    <li key={c.id} className="glass-flat p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2"><strong>{c.kind}</strong><Badge tone={BGV_TONE[c.status]}>{BGV_LABEL[c.status]}</Badge></div>
                      <div className="faint text-xs">{c.vendor ? `${c.vendor} · ` : ""}asked {fmtDate(c.requestedOn)}{c.completedOn ? ` · done ${fmtDate(c.completedOn)}` : ""}</div>
                      {c.note && <div className="dim mt-1">{c.note}</div>}
                      <div className="mt-1 flex flex-wrap items-center gap-3 text-xs">
                        {c.reportDocId && reportOk.has(c.reportDocId) && <Link className="underline" href={`/app/vault/${c.reportDocId}`}>Open report</Link>}
                        {canManage && <details><summary className="cursor-pointer underline">Update</summary>
                          <ActionForm action={saveBgvAction.bind(null, id, c.id)} submit="Save" encType="multipart/form-data" className="mt-2 grid gap-2">
                            <BgvFields v={c} />
                          </ActionForm></details>}
                        {canManage && <form action={deleteBgvAction.bind(null, c.id)}><button className="underline" type="submit">Delete</button></form>}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {canManage && (
                <details><summary className="btn btn-sm">Add a check</summary>
                  <ActionForm action={saveBgvAction.bind(null, id, null)} submit="Add check" encType="multipart/form-data" resetOnOk className="mt-3 grid gap-2"><BgvFields /></ActionForm>
                </details>
              )}
            </Card>
          </div>

          <div className="grid content-start gap-5">
            <Card>
              <h2 className="h-section mb-1">Ask for documents</h2>
              <p className="dim mb-3 text-sm">Sends {e.name.split(" ")[0]} a private link to upload papers from their phone. No sign-in. The link expires, and what they upload goes straight into the document vault.</p>
              {open && (
                <div className="glass-flat mb-3 p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2"><strong>Open request</strong><span className="faint text-xs">until {fmtDate(open.expiresAt)}{open.openedAt ? " · opened" : " · not opened yet"}</span></div>
                  <RequestStatus r={open} />
                  {canManage && <div className="mt-2 flex flex-wrap items-center gap-3">
                    <ActionForm action={resendRequestAction.bind(null, id, open.id)} submit="Send the link again" small className="flex items-center gap-2" />
                    <form action={withdrawRequestAction.bind(null, id, open.id)}><button className="text-xs underline" type="submit">Withdraw the link</button></form>
                  </div>}
                  <p className="faint mt-2 text-xs">Reminders go out every 2 days until everything required is in (5 at most).</p>
                </div>
              )}
              {requests.filter((r) => r !== open).slice(0, 2).map((r) => (
                <p key={r.id} className="faint mb-2 text-xs">{r.completedAt ? `Completed ${fmtDate(r.completedAt)}` : r.revokedAt ? "Withdrawn" : "Expired"} · asked {fmtDate(r.createdAt)}</p>
              ))}
              {canManage && (
                <ActionForm action={createRequestAction.bind(null, id)} submit={open ? "Make a new link" : "Make the link"}>
                  <fieldset className="grid gap-1 text-sm"><legend className="faint mb-1 text-xs">Documents to ask for</legend>
                    {REQUEST_CHOICES.map((c) => <label key={c.key} className="flex items-center gap-2"><input type="checkbox" name="item" value={c.key} defaultChecked={c.required} /> {c.label}{c.required ? "" : " (optional)"}</label>)}
                  </fieldset>
                  <Field label="Link works for"><select className="input" name="days" defaultValue="14">{REQUEST_DAY_CHOICES.map((d) => <option key={d} value={d}>{d} days</option>)}</select></Field>
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="send" defaultChecked /> Send it now by WhatsApp and email (where {e.name.split(" ")[0]} has a phone or email)</label>
                  <p className="faint text-xs">A new link replaces any open one. Accepted files: {FILE_TYPES_HELP}.</p>
                </ActionForm>
              )}
            </Card>

            <Card>
              <h2 className="h-section mb-1">Welcome message</h2>
              <p className="dim mb-3 text-sm">{onboarding.welcomeSentAt ? `Sent on ${fmtDate(onboarding.welcomeSentAt)}. You can send another.` : "A short message for the day before or on the joining day: where to go, when, whom to ask for."}</p>
              {canManage && (
                <ActionForm action={sendWelcomeAction.bind(null, id)} submit="Send welcome">
                  <Field label="Day-one details" hint="Short and plain. This goes in the message as written."><textarea className="input" name="details" rows={3} maxLength={600} defaultValue={onboarding.dayOneDetails ?? ""} placeholder="Report to the front desk at 9:30 am with your original ID. Ask for Meera from HR." /></Field>
                </ActionForm>
              )}
            </Card>
          </div>
        </div>
      )}
    </>
  );
}

function RequestStatus({ r }: { r: Awaited<ReturnType<typeof requestsFor>>[number] }) {
  const s = requestStatus(r.items, r.received.keys());
  return (
    <ul className="mt-2 grid gap-1">
      {r.items.map((i) => {
        const n = r.received.get(i.key) ?? 0;
        return <li key={i.key} className="flex items-center justify-between gap-2"><span>{i.label}</span><Badge tone={n ? "green" : i.required ? "red" : "dim"}>{n ? `${n} received` : i.required ? "Missing" : "Optional"}</Badge></li>;
      })}
      {s.complete && <li className="faint text-xs">All required papers are in. Find them in the vault.</li>}
    </ul>
  );
}

function BgvFields({ v }: { v?: { kind: string; vendor: string | null; status: string; requestedOn: Date; completedOn: Date | null; note: string | null } }) {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Check"><select className="input" name="kind" defaultValue={v?.kind ?? "Identity"}>{BGV_KINDS.map((k) => <option key={k}>{k}</option>)}{v && !(BGV_KINDS as readonly string[]).includes(v.kind) && <option>{v.kind}</option>}</select></Field>
        <Field label="Vendor"><input className="input" name="vendor" defaultValue={v?.vendor ?? ""} maxLength={80} /></Field>
        <Field label="Status"><select className="input" name="status" defaultValue={v?.status ?? "REQUESTED"}>{Object.entries(BGV_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <Field label="Asked on"><input className="input" type="date" name="requestedOn" defaultValue={isoDate(v?.requestedOn ?? new Date())} /></Field>
        <Field label="Finished on" hint="For Clear or Discrepancy"><input className="input" type="date" name="completedOn" defaultValue={v?.completedOn ? isoDate(v.completedOn) : ""} /></Field>
        <Field label="Report" hint={v ? "Add or replace the vendor report" : "Optional"}><input className="input" type="file" name="report" accept=".pdf,.png,.jpg,.jpeg,.docx" /></Field>
      </div>
      <Field label="Note"><input className="input" name="note" defaultValue={v?.note ?? ""} maxLength={500} /></Field>
    </>
  );
}
