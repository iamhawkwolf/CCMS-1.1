import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { clientScope, requireStaff } from "@/lib/auth/context";
import { isFeatureOn } from "@/lib/features/server";
import { can } from "@/lib/auth/permissions";
import { DEFAULT_SEND_DAY, MAX_SEND_DAY, MIN_SEND_DAY, monthLabel, recentPeriods } from "@/lib/reports/rules";
import { history } from "@/lib/reports/service";
import { sectionsOn } from "@/lib/analytics/load";
import { ReportsTabs } from "@/components/analytics-ui";
import { ActionForm } from "@/components/action-form";
import { ModuleOff } from "@/components/people-tabs";
import { Badge, Card, Empty, ErrorLine, Field, Notice, PageHeader, fmtDate } from "@/components/ui";
import { prepareAction, savePlanAction } from "./actions";

export const metadata: Metadata = { title: "Monthly reports" };

export default async function MonthlyReportsPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const ctx = await requireStaff();
  if (!(await isFeatureOn("analytics", ctx.consultancyId, ctx.plan))) return <ModuleOff name="Reports and analytics" />;
  const { error } = await searchParams;
  const admin = can(ctx.role, "reports.manage");
  const now = new Date();
  const [clients, rows, sections] = await Promise.all([
    db.client.findMany({ where: { ...clientScope(ctx), active: true }, orderBy: { name: "asc" }, select: { id: true, name: true, reportPlan: true } }),
    history(db, ctx),
    sectionsOn(ctx),
  ]);
  const periods = recentPeriods(now, 12);

  return (
    <>
      <PageHeader eyebrow="Reports" title="Monthly reports" />
      <ReportsTabs active="monthly" query="" sections={sections} monthly />
      {error && <ErrorLine>{error}</ErrorLine>}
      <div className="mb-5 max-w-3xl">
        <Notice>
          A branded PDF for each client with last month&apos;s compliance, hiring, invoices and headcount. On the 1st a draft is made so you can read it and add a note; on the send day it goes by email and WhatsApp and is saved in the client&apos;s portal.
          {!admin ? " Only an admin sets this up and sends reports." : ""}
        </Notice>
      </div>
      {clients.length === 0 ? <Empty title="No clients yet" hint="Reports appear once you have clients." /> : (
        <div className="grid max-w-4xl gap-4">
          {clients.map((c) => {
            const p = c.reportPlan;
            const mine = rows.filter((r) => r.clientId === c.id);
            return (
              <Card key={c.id}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <Link href={`/app/clients/${c.id}`} className="h-section hover:underline">{c.name}</Link>
                    <div className="faint text-xs">{p?.enabled ? `Sent on day ${p.sendDay} of each month${p.holdForApproval ? " after you approve it" : ""}` : "Not scheduled"}</div>
                  </div>
                  {admin && (
                    <form action={prepareAction} className="flex items-center gap-2">
                      <input type="hidden" name="clientId" value={c.id} />
                      <select className="input" name="period" aria-label={`Month for ${c.name}`} defaultValue={periods[0]}>{periods.map((x) => <option key={x} value={x}>{monthLabel(x)}</option>)}</select>
                      <button className="btn btn-sm" type="submit">Prepare / preview</button>
                    </form>
                  )}
                </div>
                {mine.length > 0 && (
                  <table className="table mt-3">
                    <thead><tr><th>Month</th><th>Status</th><th>Sent</th><th /></tr></thead>
                    <tbody>{mine.slice(0, 6).map((r) => (
                      <tr key={r.id}>
                        <td><Link className="font-semibold hover:underline" href={`/app/reports/${r.id}`}>{monthLabel(r.period)}</Link></td>
                        <td><Badge tone={r.status === "SENT" ? "green" : "dim"}>{r.status === "SENT" ? "sent" : "draft"}</Badge></td>
                        <td>{r.sentAt ? fmtDate(r.sentAt) : "-"}</td>
                        <td><a className="underline text-sm" href={`/api/reports/${r.id}/pdf`} target="_blank" rel="noreferrer">PDF</a></td>
                      </tr>
                    ))}</tbody>
                  </table>
                )}
                {admin && (
                  <details className="mt-3">
                    <summary className="cursor-pointer text-sm underline">{p ? "Change the schedule and recipients" : "Set up the monthly report"}</summary>
                    <ActionForm action={savePlanAction.bind(null, c.id)} submit="Save" className="mt-3 grid max-w-xl gap-3">
                      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={p?.enabled ?? false} /> Send this report every month</label>
                      <Field label="Send on this day of the month" hint={`${MIN_SEND_DAY} to ${MAX_SEND_DAY}. The numbers for a month are complete only after it ends.`}><input className="input" name="sendDay" inputMode="numeric" defaultValue={String(p?.sendDay ?? DEFAULT_SEND_DAY)} /></Field>
                      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="hold" defaultChecked={p?.holdForApproval ?? false} /> Wait for me to approve it before sending</label>
                      <Field label="Email addresses" hint="Separate with commas or spaces"><textarea className="input" name="emails" rows={2} defaultValue={(p?.emails ?? []).join(", ")} /></Field>
                      <Field label="WhatsApp numbers" hint="One per line. The client's WhatsApp reminders switch applies."><textarea className="input" name="whatsapp" rows={2} defaultValue={(p?.whatsapp ?? []).join("\n")} /></Field>
                    </ActionForm>
                  </details>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
