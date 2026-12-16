import type { Metadata } from "next";
import { ActivityTimeline } from "@/components/activity-timeline";
import { notFound } from "next/navigation";
import Link from "next/link";
import { db } from "@/lib/db";
import { getClientFor, requireStaff } from "@/lib/auth/context";
import { STATES } from "@/lib/compliance/rules";
import { loadSettings } from "@/lib/features/server";
import { resolveAll } from "@/lib/features/resolve";
import { FeatureSwitches } from "@/components/feature-switches";
import { Badge, Card, DueBadge, Empty, PageHeader, fmtDate } from "@/components/ui";
import { InviteForm } from "@/components/invite-form";
import { archiveClient, assignConsultant, regenerateCompliance, restoreClient, setFeeTerms, setReviewReminderDays } from "../actions";
import { createInvite, unassignClient } from "../../team/actions";
import { STATUS_LABEL } from "@/lib/requisition/rules";
import { completeTask } from "../../tasks/actions";

export const metadata: Metadata = { title: "Client" };

export default async function ClientPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const ctx = await requireStaff();
  const [{ id }, { error, notice }] = await Promise.all([params, searchParams]);
  const client = await getClientFor(ctx, id);
  if (!client) notFound();

  const [tasks, requisitions, assigned, staff, settings, portalUsers, pendingInvites] = await Promise.all([
    db.task.findMany({ where: { clientId: id, status: { not: "DONE" } }, orderBy: { dueDate: "asc" }, take: 10, include: { assignee: { select: { name: true } } } }),
    db.requisition.findMany({ where: { clientId: id }, orderBy: { createdAt: "desc" }, take: 5, include: { _count: { select: { profiles: true } } } }),
    db.clientAssignment.findMany({ where: { clientId: id }, include: { user: { select: { id: true, name: true } } } }),
    ctx.role === "ADMIN" ? db.user.findMany({ where: { consultancyId: ctx.consultancyId, role: { not: "CLIENT_USER" }, active: true }, select: { id: true, name: true } }) : Promise.resolve([]),
    loadSettings(ctx.consultancyId, id),
    db.user.findMany({ where: { clientId: id, role: "CLIENT_USER" }, select: { id: true, name: true, email: true, active: true } }),
    ctx.role === "ADMIN" ? db.invite.findMany({ where: { clientId: id, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } }, select: { email: true } }) : Promise.resolve([]),
  ]);
  const states = resolveAll(ctx.plan, settings.account, settings.client);
  const portalOn = states.find((s) => s.key === "client_portal")?.enabled;
  const calendarOn = states.find((s) => s.key === "compliance_calendar")?.enabled;
  const reqOn = states.find((s) => s.key === "requisition_tracker")?.enabled;
  const assignedIds = new Set(assigned.map((a) => a.userId));
  const unassigned = staff.filter((u) => !assignedIds.has(u.id));

  return (
    <>
      <PageHeader eyebrow={STATES[client.state] ?? client.state} title={client.name}>
        <div className="flex flex-wrap gap-1.5">
          {!client.active && <Badge tone="dim">Archived</Badge>}
          {client.pfNumber && <Badge tone="dim">PF</Badge>}
          {client.esiNumber && <Badge tone="dim">ESI</Badge>}
          {client.ptNumber && <Badge tone="dim">PT</Badge>}
          {client.tan && <Badge tone="dim">TDS</Badge>}
          {client.lwfNumber && <Badge tone="dim">LWF</Badge>}
        </div>
      </PageHeader>

      {notice && <p role="status" className="badge b-green mb-4" style={{ textTransform: "none" }}>{notice}</p>}
      {error && <p role="alert" className="badge b-red mb-4" style={{ textTransform: "none" }}>{error}</p>}
      {!client.active && <p className="dim mb-4 text-sm">This client is archived: it does not use a place on your plan, and its portal logins are switched off. Restore it to work on it again.</p>}
      <div className="grid gap-5 xl:grid-cols-[3fr_2fr]">
        <div className="grid content-start gap-5">
          {ctx.role === "ADMIN" && (
            <Card>
              <h2 className="h-section mb-1">Placement fee</h2>
              <p className="dim mb-3 text-sm">What {client.name} pays when a candidate joins. When you mark someone as joined, a draft invoice for this fee is made for you to review and send. Fees are set for each client separately; there is no account-wide default, so set this for every new client.</p>
              <form action={setFeeTerms.bind(null, id)} className="grid gap-3 sm:grid-cols-2">
                <label className="field"><span>Fee</span><select className="input" name="kind" defaultValue={client.feeKind ?? ""}><option value="">None set</option><option value="PERCENT">A percentage of annual CTC</option><option value="FIXED">A fixed fee</option></select></label>
                <label className="field"><span>Percentage of CTC</span><input className="input" name="percent" type="number" step="0.01" min={0} max={100} defaultValue={client.feePercent === null ? "" : String(client.feePercent)} placeholder="8.33" /></label>
                <label className="field"><span>Or fixed fee (₹)</span><input className="input" name="fixed" type="number" min={0} defaultValue={client.feeFixedPaise === null ? "" : client.feeFixedPaise / 100} /></label>
                <label className="field"><span>Payment terms (days)</span><input className="input" name="termsDays" type="number" min={0} max={120} defaultValue={client.feeTermsDays} /></label>
                <label className="field"><span>Replacement guarantee (days)</span><input className="input" name="guaranteeDays" type="number" min={0} max={365} defaultValue={client.guaranteeDays} /></label>
                <div className="flex items-end"><button className="btn btn-sm btn-primary" type="submit">Save fee terms</button></div>
              </form>
            </Card>
          )}
          {ctx.role === "ADMIN" && (
            <Card>
              <h2 className="h-section mb-1">{client.active ? "Archive this client" : "Restore this client"}</h2>
              <p className="dim mb-3 text-sm">{client.active ? "Archiving stops this client using a place on your plan and switches off its portal logins. Nothing is deleted, and you can restore it later. A client with open requisitions cannot be archived." : "Restoring brings it back into your lists and switches its portal logins on again, if your plan has room."}</p>
              <form action={(client.active ? archiveClient : restoreClient).bind(null, id)}><button className="btn btn-sm" type="submit">{client.active ? "Archive client" : "Restore client"}</button></form>
            </Card>
          )}
          <Card>
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="h-section">Upcoming compliance and tasks</h2>
              {calendarOn && (
                <form action={regenerateCompliance.bind(null, id)}><button className="btn btn-sm" type="submit">Refresh calendar</button></form>
              )}
            </div>
            {tasks.length === 0 ? <Empty title="Nothing pending" hint={calendarOn ? "Refresh the calendar to generate the next deadlines." : "The compliance calendar is switched off for this client."} /> : (
              <table className="table">
                <thead><tr><th>Task</th><th>Due</th><th>Owner</th><th /></tr></thead>
                <tbody>
                  {tasks.map((t) => (
                    <tr key={t.id}>
                      <td>{t.complianceKind && <Badge tone="dim">{t.complianceKind}</Badge>} <span className="ml-1">{t.title}</span></td>
                      <td><div>{fmtDate(t.dueDate)}</div><DueBadge due={t.dueDate} /></td>
                      <td className="dim whitespace-nowrap">{t.assignee?.name ?? "Unassigned"}</td>
                      <td><form action={completeTask.bind(null, t.id)}><button className="btn btn-sm" type="submit">Mark done</button></form></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>

          {reqOn && (
            <Card>
              <div className="mb-3 flex items-center justify-between"><h2 className="h-section">Requisitions</h2><Link href={`/app/requisitions?client=${id}`} className="gradient-text text-sm font-semibold">View all</Link></div>
              {requisitions.length === 0 ? <p className="dim text-sm">No requisitions yet.</p> : (
                <ul className="grid gap-2">
                  {requisitions.map((r) => (
                    <li key={r.id}><Link href={`/app/requisitions/${r.id}`} className="glass-flat flex items-center justify-between gap-3 px-4 py-3"><span className="font-semibold">{r.title}</span><span className="faint text-sm">{r._count.profiles} profiles · {STATUS_LABEL[r.status].toLowerCase()}</span></Link></li>
                  ))}
                </ul>
              )}
              <form action={setReviewReminderDays.bind(null, id)} className="mt-4 flex flex-wrap items-end gap-2 border-t pt-3" style={{ borderColor: "var(--line)" }}>
                <label className="field"><span>Remind this client about unreviewed candidates after (days)</span><input className="input !w-24" name="days" type="number" min={1} max={30} defaultValue={client.reviewReminderDays} required /></label>
                <button className="btn btn-sm" type="submit">Save</button>
                <span className="faint text-xs">A second reminder goes at twice that, and the admins are told at three times.</span>
              </form>
            </Card>
          )}
        </div>

        <div className="grid content-start gap-5">
          <Card>
            <h2 className="h-section mb-3">Team on this client</h2>
            <ul className="mb-3 grid gap-1.5 text-sm">
              {assigned.map((a) => (
                <li key={a.userId} className="flex items-center justify-between gap-2">
                  <span>{a.user.name}</span>
                  {ctx.role === "ADMIN" && <form action={unassignClient.bind(null, a.userId, id)}><button className="btn btn-sm" type="submit" aria-label={`Remove ${a.user.name} from this client`}>Remove</button></form>}
                </li>
              ))}
            </ul>
            {ctx.role === "ADMIN" && unassigned.length > 0 && (
              <form action={assignConsultant.bind(null, id)} className="flex gap-2">
                <select className="input" name="userId" aria-label="Assign consultant">{unassigned.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
                <button className="btn btn-sm" type="submit">Assign</button>
              </form>
            )}
          </Card>
          {ctx.role === "ADMIN" && portalOn && (
            <Card>
              <h2 className="h-section mb-3">Client portal access</h2>
              <ul className="mb-3 grid gap-1.5 text-sm">{portalUsers.map((u) => <li key={u.id}>{u.name} <span className="faint">· {u.email}</span>{!u.active && <> <Badge tone="red">Deactivated</Badge></>}</li>)}{portalUsers.length === 0 && <li className="dim">No client logins yet.</li>}</ul>
              {pendingInvites.length > 0 && <p className="faint mb-3 text-xs">Waiting to accept: {pendingInvites.map((i) => i.email).join(", ")}. <Link href="/app/team" className="accent">Manage on the Team page</Link></p>}
              <InviteForm action={createInvite} clients={[]} fixedClientId={id} />
            </Card>
          )}
          {ctx.role === "ADMIN" && (
            <Card>
              <h2 className="h-section">Feature overrides</h2>
              <p className="dim mb-3 mt-1 text-sm">Change a switch for this client only. Everything else follows your account defaults.</p>
              <FeatureSwitches states={states} scope={id} overrides={settings.client} />
            </Card>
          )}
        </div>
      </div>
      <div className="mt-6"><ActivityTimeline ctx={ctx} entity="Client" id={id} /></div>
    </>
  );
}
