import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { clientScope, requireStaff } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { moduleOn } from "@/lib/hr/gate";
import { monthKey } from "@/lib/hr/leave";
import { utcDate } from "@/lib/hr/dates";
import { istToday } from "@/lib/time";
import { FILE_TYPES_HELP } from "@/lib/vault/rules";
import { staffDocWhere } from "@/lib/vault/service";
import { ActionForm } from "@/components/action-form";
import { LeaveTabs } from "@/components/leave-tabs";
import { ModuleOff, PeopleTabs } from "@/components/people-tabs";
import { Badge, Card, Empty, Field, PageHeader } from "@/components/ui";
import { uploadAttendanceAction } from "../actions";

export const metadata: Metadata = { title: "Attendance files" };

export default async function AttendancePage() {
  const ctx = await requireStaff();
  if (!(await moduleOn(ctx, "leave"))) return <ModuleOff name="Leave and holidays" />;
  const canManage = can(ctx.role, "employees.manage");
  const vaultOn = await moduleOn(ctx, "document_vault");
  const clients = await db.client.findMany({ where: { ...clientScope(ctx), active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const today = istToday(new Date());
  const months = Array.from({ length: 6 }, (_, i) => monthKey(utcDate(today.getUTCFullYear(), today.getUTCMonth() + 1 - i, 1)));
  const docs = await db.vaultDoc.findMany({ where: staffDocWhere(ctx, { category: "ATTENDANCE", employeeId: null, deletedAt: null, period: { in: months } }), select: { id: true, clientId: true, period: true, currentVersion: true } });
  const doc = (clientId: string, m: string) => docs.find((d) => d.clientId === clientId && d.period === m);

  return (
    <>
      <PageHeader eyebrow="People" title="Attendance files" />
      <PeopleTabs ctx={ctx} active="leave" />
      <LeaveTabs active="attendance" />
      {clients.length === 0 ? <Empty title="No clients yet" hint="Add a client first." /> : (
        <div className="grid gap-5">
          <Card>
            <h2 className="h-section mb-1">Month by month</h2>
            <p className="dim mb-3 text-sm">The monthly attendance file for each client, kept in the document vault. Upload again for the same month and the new file becomes the next version.</p>
            <div className="overflow-x-auto">
              <table className="table">
                <thead><tr><th>Client</th>{months.map((m) => <th key={m} className="text-center">{m}</th>)}</tr></thead>
                <tbody>
                  {clients.map((c) => (
                    <tr key={c.id}>
                      <td className="font-semibold">{c.name}</td>
                      {months.map((m) => {
                        const d = doc(c.id, m);
                        return <td key={m} className="text-center">{d ? (vaultOn ? <Link href={`/app/vault/${d.id}`}><Badge tone="green">{d.currentVersion > 1 ? `v${d.currentVersion}` : "Uploaded"}</Badge></Link> : <Badge tone="green">Uploaded</Badge>) : <span className="faint">-</span>}</td>;
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          {canManage && (
            <Card>
              <h2 className="h-section mb-3">Upload a month</h2>
              <ActionForm action={uploadAttendanceAction} submit="Upload" resetOnOk encType="multipart/form-data">
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="Client"><select className="input" name="clientId" required defaultValue="">{<option value="" disabled>Choose</option>}{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
                  <Field label="Month"><input className="input" type="month" name="month" required defaultValue={months[0]} /></Field>
                  <Field label="File" hint={FILE_TYPES_HELP}><input className="input" type="file" name="file" required accept=".pdf,.png,.jpg,.jpeg,.xlsx,.xls,.csv" /></Field>
                </div>
                <p className="faint text-xs">Any format your client sends is kept as it is. Reading the numbers from it comes later, with payroll hand-off and contract-staff billing.</p>
              </ActionForm>
            </Card>
          )}
        </div>
      )}
    </>
  );
}
