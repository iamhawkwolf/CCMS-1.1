import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { clientScope, requireStaff } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { moduleOn } from "@/lib/hr/gate";
import { employeeScope } from "@/lib/hr/service";
import { isoDate } from "@/lib/hr/dates";
import { typesFor } from "@/lib/hr/leave-service";
import { istToday } from "@/lib/time";
import { ActionForm } from "@/components/action-form";
import { LeaveTabs } from "@/components/leave-tabs";
import { ModuleOff, PeopleTabs } from "@/components/people-tabs";
import { Badge, Card, Empty, Field, PageHeader, fmtDate } from "@/components/ui";
import { approveAction, cancelAction, enterRequestAction, rejectAction } from "./actions";

export const metadata: Metadata = { title: "Leave" };

const TONE = { PENDING: "blue", APPROVED: "green", REJECTED: "red", CANCELLED: "dim" } as const;
const LABEL = { PENDING: "Waiting", APPROVED: "Approved", REJECTED: "Rejected", CANCELLED: "Cancelled" } as const;
const range = (a: Date, b: Date): string => (isoDate(a) === isoDate(b) ? fmtDate(a) : `${fmtDate(a)} to ${fmtDate(b)}`);

export default async function LeavePage({ searchParams }: { searchParams: Promise<{ client?: string }> }) {
  const ctx = await requireStaff();
  if (!(await moduleOn(ctx, "leave"))) return <ModuleOff name="Leave and holidays" />;
  const sp = await searchParams;
  const canManage = can(ctx.role, "employees.manage");
  const clients = await db.client.findMany({ where: { ...clientScope(ctx), active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const chosen = clients.find((c) => c.id === sp.client) ?? clients[0];
  const scope = { employee: employeeScope(ctx) };
  const [pending, recent, people, types] = await Promise.all([
    db.leaveRequest.findMany({ where: { status: "PENDING", ...scope }, orderBy: { createdAt: "asc" }, take: 100, include: { employee: { select: { id: true, name: true, client: { select: { name: true } } } }, leaveType: { select: { code: true, name: true } } } }),
    db.leaveRequest.findMany({ where: { status: { not: "PENDING" }, ...scope }, orderBy: { decidedAt: "desc" }, take: 20, include: { employee: { select: { id: true, name: true, client: { select: { name: true } } } }, leaveType: { select: { code: true } } } }),
    chosen ? db.employee.findMany({ where: { clientId: chosen.id, status: { not: "EXITED" }, ...scope.employee }, orderBy: { name: "asc" }, select: { id: true, name: true } }) : Promise.resolve([]),
    chosen ? typesFor(db, chosen.id) : Promise.resolve([]),
  ]);
  const today = istToday(new Date());

  return (
    <>
      <PageHeader eyebrow="People" title="Leave" />
      <PeopleTabs ctx={ctx} active="leave" />
      <LeaveTabs active="requests" client={chosen?.id} />

      <Card className="mb-5">
        <h2 className="h-section mb-3">Waiting for a decision</h2>
        {pending.length === 0 ? <p className="faint text-sm">Nothing is waiting.</p> : (
          <ul className="grid gap-3">
            {pending.map((r) => (
              <li key={r.id} className="glass-flat p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div><Link href={`/app/employees/${r.employee.id}/leave`} className="font-semibold">{r.employee.name}</Link> <span className="faint">· {r.employee.client.name}</span></div>
                  <div className="flex items-center gap-2"><Badge tone="blue">{r.leaveType.name}</Badge>{r.viaLink && <Badge tone="dim">asked by link</Badge>}</div>
                </div>
                <div className="dim mt-1">{range(r.fromDate, r.toDate)}{r.half ? " (half day)" : ""} · {Number(r.days)} day{Number(r.days) === 1 ? "" : "s"}{r.reason ? ` · ${r.reason}` : ""}</div>
                {canManage && (
                  <div className="mt-2 flex flex-wrap items-start gap-3">
                    <ActionForm action={approveAction.bind(null, r.id)} submit="Approve" className="flex flex-wrap items-center gap-2"><input className="input" style={{ maxWidth: "14rem" }} name="note" placeholder="Note (optional)" aria-label="Note" /></ActionForm>
                    <ActionForm action={rejectAction.bind(null, r.id)} submit="Reject" danger className="flex flex-wrap items-center gap-2"><input className="input" style={{ maxWidth: "14rem" }} name="note" placeholder="Reason (shown to them)" aria-label="Reason" /></ActionForm>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {canManage && (
        <Card className="mb-5">
          <h2 className="h-section mb-1">Enter leave for someone</h2>
          {!chosen ? <p className="faint text-sm">Add a client first.</p> : (
            <>
              <form className="mb-3 flex flex-wrap items-center gap-2" action="/app/leave">
                <select className="input" style={{ maxWidth: "16rem" }} name="client" defaultValue={chosen.id} aria-label="Client">{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                <button className="btn btn-sm" type="submit">Show</button>
              </form>
              {types.length === 0 ? <p className="faint text-sm">{chosen.name} has no leave types yet. <Link className="underline" href={`/app/leave/policy?client=${chosen.id}`}>Set up the leave policy</Link>.</p> : people.length === 0 ? <p className="faint text-sm">{chosen.name} has no employees yet.</p> : (
                <ActionForm action={enterRequestAction.bind(null, null)} submit="Save leave" resetOnOk>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field label="Employee"><select className="input" name="employeeId" required defaultValue="">{<option value="" disabled>Choose</option>}{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
                    <Field label="Type"><select className="input" name="leaveTypeId" required>{types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
                    <Field label="First day"><input className="input" type="date" name="from" required defaultValue={isoDate(today)} /></Field>
                    <Field label="Last day" hint="Leave empty for one day"><input className="input" type="date" name="to" /></Field>
                    <Field label="Reason"><input className="input" name="reason" maxLength={300} /></Field>
                    <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" name="half" /> Half day</label>
                  </div>
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="approveNow" defaultChecked /> Approve straight away (takes the days off the balance)</label>
                  <p className="faint text-xs">Weekly offs and holidays are not counted. Dates up to a year back are accepted.</p>
                </ActionForm>
              )}
            </>
          )}
        </Card>
      )}

      <Card>
        <h2 className="h-section mb-3">Recently decided</h2>
        {recent.length === 0 ? <Empty title="No leave decided yet" hint="Approved, rejected and cancelled requests appear here." /> : (
          <table className="table">
            <thead><tr><th>Employee</th><th>Type</th><th>Dates</th><th>Days</th><th>Status</th><th /></tr></thead>
            <tbody>
              {recent.map((r) => (
                <tr key={r.id}>
                  <td><Link href={`/app/employees/${r.employee.id}/leave`} className="font-semibold">{r.employee.name}</Link><div className="faint text-xs">{r.employee.client.name}</div></td>
                  <td>{r.leaveType.code}</td><td>{range(r.fromDate, r.toDate)}{r.half ? " (half)" : ""}</td><td>{Number(r.days)}</td>
                  <td><Badge tone={TONE[r.status]}>{LABEL[r.status]}</Badge></td>
                  <td className="text-right">{canManage && r.status === "APPROVED" && <form action={cancelAction.bind(null, r.id)}><button className="faint text-xs underline" type="submit">Cancel and return days</button></form>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}
