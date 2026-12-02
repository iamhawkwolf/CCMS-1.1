import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { moduleOn } from "@/lib/hr/gate";
import { STATUS_LABEL } from "@/lib/hr/employee";
import { isoDate } from "@/lib/hr/dates";
import { LEDGER_LABEL } from "@/lib/hr/leave";
import { balancesFor, typesFor } from "@/lib/hr/leave-service";
import { employeeFor } from "@/lib/hr/service";
import { istToday } from "@/lib/time";
import { ActionForm } from "@/components/action-form";
import { ModuleOff } from "@/components/people-tabs";
import { STATUS_TONE } from "@/components/status-tone";
import { Badge, Card, Field, PageHeader, fmtDate } from "@/components/ui";
import { adjustAction, cancelAction, enterRequestAction, makeLinkAction, revokeLinkAction } from "../../../leave/actions";

export const metadata: Metadata = { title: "Employee leave" };

const TONE = { PENDING: "blue", APPROVED: "green", REJECTED: "red", CANCELLED: "dim" } as const;
const LABEL = { PENDING: "Waiting", APPROVED: "Approved", REJECTED: "Rejected", CANCELLED: "Cancelled" } as const;

export default async function EmployeeLeave({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff();
  const { id } = await params;
  const e = await employeeFor(db, ctx, id);
  if (!e) notFound();
  if (!(await moduleOn(ctx, "leave", e.clientId))) return <ModuleOff name="Leave and holidays" />;
  const canManage = can(ctx.role, "employees.manage");
  const today = istToday(new Date());
  const balances = await balancesFor(db, e, today);
  const [types, requests, ledger, link] = await Promise.all([
    typesFor(db, e.clientId),
    db.leaveRequest.findMany({ where: { employeeId: id }, orderBy: { fromDate: "desc" }, take: 30, include: { leaveType: { select: { code: true, name: true } } } }),
    db.leaveLedger.findMany({ where: { employeeId: id }, orderBy: [{ date: "desc" }, { createdAt: "desc" }], take: 60, include: { leaveType: { select: { code: true } } } }),
    db.leaveLink.findFirst({ where: { employeeId: id, revokedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" } }),
  ]);
  const range = (a: Date, b: Date): string => (isoDate(a) === isoDate(b) ? fmtDate(a) : `${fmtDate(a)} to ${fmtDate(b)}`);

  return (
    <>
      <PageHeader eyebrow={`${e.client.name} · Leave`} title={e.name} back={`/app/employees/${id}`}>
        <Badge tone={STATUS_TONE[e.status]}>{STATUS_LABEL[e.status]}</Badge>
        <Link className="btn btn-sm" href={`/app/leave?client=${e.clientId}`}>All leave</Link>
      </PageHeader>

      <div className="grid gap-5 xl:grid-cols-[3fr_2fr]">
        <div className="grid content-start gap-5">
          <Card>
            <h2 className="h-section mb-3">Balances</h2>
            {types.length === 0 ? <p className="faint text-sm">{e.client.name} has no leave types yet. <Link className="underline" href={`/app/leave/policy?client=${e.clientId}`}>Set up the leave policy</Link>.</p> : (
              <div className="grid gap-3 sm:grid-cols-3">
                {balances.filter((b) => b.paid).map((b) => (
                  <div key={b.typeId} className="glass-flat p-3">
                    <div className="num text-3xl leading-none">{b.balance}</div>
                    <div className="dim mt-1 text-sm">{b.name}</div>
                    <div className="faint text-xs">taken this year {b.takenThisYear}{b.pending ? ` · ${b.pending} waiting` : ""}</div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card>
            <h2 className="h-section mb-3">Requests</h2>
            {requests.length === 0 ? <p className="faint text-sm">No leave requested yet.</p> : (
              <table className="table mb-4">
                <thead><tr><th>Type</th><th>Dates</th><th>Days</th><th>Status</th><th /></tr></thead>
                <tbody>
                  {requests.map((r) => (
                    <tr key={r.id}>
                      <td>{r.leaveType.code}</td><td>{range(r.fromDate, r.toDate)}{r.half ? " (half)" : ""}{r.reason && <div className="faint text-xs">{r.reason}</div>}</td><td>{Number(r.days)}</td>
                      <td><Badge tone={TONE[r.status]}>{LABEL[r.status]}</Badge>{r.decisionNote && <div className="faint text-xs">{r.decisionNote}</div>}</td>
                      <td className="text-right">{canManage && (r.status === "APPROVED" || r.status === "PENDING") && <form action={cancelAction.bind(null, r.id)}><button className="faint text-xs underline" type="submit">Cancel</button></form>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {canManage && types.length > 0 && e.status !== "EXITED" && (
              <details><summary className="btn btn-sm">Enter leave</summary>
                <ActionForm action={enterRequestAction.bind(null, id)} submit="Save leave" resetOnOk className="mt-3 grid gap-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Type"><select className="input" name="leaveTypeId">{types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
                    <Field label="Reason"><input className="input" name="reason" maxLength={300} /></Field>
                    <Field label="First day"><input className="input" type="date" name="from" required defaultValue={isoDate(today)} /></Field>
                    <Field label="Last day" hint="Leave empty for one day"><input className="input" type="date" name="to" /></Field>
                  </div>
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="half" /> Half day</label>
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="approveNow" defaultChecked /> Approve straight away</label>
                </ActionForm>
              </details>
            )}
          </Card>

          <Card>
            <h2 className="h-section mb-1">Ledger</h2>
            <p className="dim mb-3 text-sm">Every change to a balance, newest first. Nothing here is edited; a mistake is put right with another line.</p>
            {ledger.length === 0 ? <p className="faint text-sm">No entries yet.</p> : (
              <table className="table">
                <thead><tr><th>Date</th><th>Type</th><th>What</th><th className="text-right">Days</th></tr></thead>
                <tbody>
                  {ledger.map((l) => (
                    <tr key={l.id}><td>{fmtDate(l.date)}</td><td>{l.leaveType.code}</td><td>{LEDGER_LABEL[l.kind]}{l.note && <span className="faint text-xs"> · {l.note}</span>}</td><td className="text-right">{Number(l.days) > 0 ? "+" : ""}{Number(l.days)}</td></tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </div>

        <div className="grid content-start gap-5">
          <Card>
            <h2 className="h-section mb-1">Their own link</h2>
            <p className="dim mb-3 text-sm">A private link where {e.name.split(" ")[0]} can see their balance and ask for leave, with no sign-in. It shows only their own leave. Making a new link stops the old one.</p>
            {link && <p className="mb-3 text-sm"><Badge tone="green">Link active until {fmtDate(link.expiresAt)}</Badge> <span className="faint text-xs">{link.lastUsedAt ? `last used ${fmtDate(link.lastUsedAt)}` : "not used yet"}</span></p>}
            {canManage && e.status !== "EXITED" && (
              <>
                <ActionForm action={makeLinkAction.bind(null, id)} submit={link ? "Make a new link" : "Make the link"}>
                  <Field label="Works for"><select className="input" name="days" defaultValue="90"><option value="30">30 days</option><option value="90">90 days</option><option value="180">180 days</option><option value="365">1 year</option></select></Field>
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="send" defaultChecked /> Send it now by WhatsApp and email (where there is a phone or email)</label>
                </ActionForm>
                {link && <form className="mt-2" action={revokeLinkAction.bind(null, id)}><button className="text-xs underline" type="submit">Withdraw the link</button></form>}
              </>
            )}
          </Card>

          {canManage && types.some((t) => t.paid) && (
            <Card>
              <h2 className="h-section mb-1">Change a balance</h2>
              <p className="dim mb-3 text-sm">For an opening balance when someone joins from before this system, or a correction. Add days, or use a minus to take them away. The reason is kept in the ledger.</p>
              <ActionForm action={adjustAction.bind(null, id)} submit="Change balance" resetOnOk>
                <div className="grid gap-3">
                  <Field label="Type"><select className="input" name="leaveTypeId">{types.filter((t) => t.paid).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
                  <Field label="Days" hint="Like 5 or -2"><input className="input" name="days" inputMode="decimal" required /></Field>
                  <Field label="Reason"><input className="input" name="note" required maxLength={150} placeholder="Opening balance from the old register" /></Field>
                </div>
              </ActionForm>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
