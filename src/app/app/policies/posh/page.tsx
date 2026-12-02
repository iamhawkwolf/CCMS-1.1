import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { clientScope, requireStaff } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { moduleOn } from "@/lib/hr/gate";
import { isoDate } from "@/lib/hr/dates";
import { POSH_ROLE_LABEL, membersToText } from "@/lib/hr/policy";
import { poshFor, poshOverview } from "@/lib/hr/policy-service";
import { istToday } from "@/lib/time";
import { ActionForm } from "@/components/action-form";
import { ModuleOff, PeopleTabs } from "@/components/people-tabs";
import { PolicyTabs } from "@/components/policy-tabs";
import { Badge, Card, Empty, Field, Notice, PageHeader, fmtDate } from "@/components/ui";
import { fileReportAction, savePoshAction, unfileReportAction } from "../actions";

export const metadata: Metadata = { title: "POSH" };

const DUE_TONE = { overdue: "red", due_soon: "blue", not_yet_due: "dim" } as const;
const DUE_LABEL = { overdue: "Overdue", due_soon: "Due soon", not_yet_due: "Not yet due" } as const;

export default async function PoshPage({ searchParams }: { searchParams: Promise<{ client?: string }> }) {
  const ctx = await requireStaff();
  if (!(await moduleOn(ctx, "policies"))) return <ModuleOff name="Policies and handbook" />;
  const sp = await searchParams;
  const canManage = can(ctx.role, "employees.manage");
  const today = istToday(new Date());
  const clients = await db.client.findMany({ where: { ...clientScope(ctx), active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const chosen = clients.find((c) => c.id === sp.client) ?? null;
  const [overview, detail] = await Promise.all([chosen ? Promise.resolve([]) : poshOverview(db, ctx), chosen ? poshFor(db, ctx, chosen.id) : Promise.resolve(null)]);
  const posh = chosen ? await db.policy.findFirst({ where: { clientId: chosen.id, templateKey: "posh", archivedAt: null }, select: { id: true } }) : null;

  return (
    <>
      <PageHeader eyebrow="People" title={chosen ? `POSH: ${chosen.name}` : "POSH"} back={chosen ? "/app/policies/posh" : undefined} />
      <PeopleTabs ctx={ctx} active="policies" />
      <PolicyTabs active="posh" />

      {!chosen || !detail ? (
        <Card>
          <h2 className="h-section mb-1">Internal Committees and annual reports</h2>
          <p className="dim mb-3 text-sm">A workplace with 10 or more employees must have an Internal Committee under the Sexual Harassment of Women at Workplace Act, 2013, and the committee reports each year on the complaints it received.</p>
          {overview.length === 0 ? <Empty title="No clients yet" /> : (
            <table className="table">
              <thead><tr><th>Client</th><th>People</th><th>Committee</th><th>Annual report</th><th /></tr></thead>
              <tbody>
                {overview.map((o) => (
                  <tr key={o.id}>
                    <td className="font-semibold"><Link href={`/app/policies/posh?client=${o.id}`}>{o.name}</Link></td><td>{o.headcount}</td>
                    <td>{o.hasCommittee ? <>{o.members} members {o.problems > 0 && <Badge tone="red">{o.problems} to fix</Badge>}</> : o.headcount >= 10 ? <Badge tone="red">Not recorded</Badge> : <span className="faint">Under 10 people</span>}</td>
                    <td>{o.due ? <><Badge tone={DUE_TONE[o.due.status]}>{DUE_LABEL[o.due.status]}</Badge> <span className="faint text-xs">{o.due.year} report, by {fmtDate(o.due.dueOn)}</span></> : <span className="faint">-</span>}</td>
                    <td className="text-right"><Link className="btn btn-sm" href={`/app/policies/posh?client=${o.id}`}>Open</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      ) : (
        <div className="grid gap-5 xl:grid-cols-[3fr_2fr]">
          <div className="grid content-start gap-5">
            <Card>
              <h2 className="h-section mb-1">Internal Committee</h2>
              <p className="dim mb-3 text-sm">{detail.headcount} {detail.headcount === 1 ? "person works" : "people work"} at {chosen.name}.{posh ? <> The <Link className="underline" href={`/app/policies/${posh.id}`}>POSH policy</Link> should name the same Presiding Officer.</> : <> There is no POSH policy for this client yet: <Link className="underline" href={`/app/policies/new?client=${chosen.id}&template=posh`}>make one</Link>.</>}</p>
              {detail.notes.length > 0 && (
                <ul className="mb-3 grid gap-1.5 text-sm">{detail.notes.map((n, i) => <li key={i} className="flex items-start gap-2"><Badge tone={n.level === "problem" ? "red" : "blue"}>{n.level === "problem" ? "Fix" : "Note"}</Badge><span>{n.message}</span></li>)}</ul>
              )}
              {detail.notes.length === 0 && detail.members.length > 0 && <p className="mb-3 text-sm"><Badge tone="green">Looks complete</Badge> <span className="faint text-xs">against the points the Act asks for. This is a prompt, not legal advice.</span></p>}
              {detail.members.length > 0 && (
                <table className="table mb-3">
                  <thead><tr><th>Name</th><th>Role</th><th>Contact</th><th>Term ends</th></tr></thead>
                  <tbody>{detail.members.map((m, i) => <tr key={i}><td className="font-semibold">{m.name}</td><td>{POSH_ROLE_LABEL[m.role]}{m.woman ? "" : " · man"}</td><td>{m.contact}</td><td>{m.termEndsOn ? fmtDate(new Date(`${m.termEndsOn}T00:00:00.000Z`)) : "-"}</td></tr>)}</tbody>
                </table>
              )}
              {canManage && (
                <details open={detail.members.length === 0}><summary className="btn btn-sm">{detail.members.length ? "Edit the committee" : "Record the committee"}</summary>
                  <ActionForm action={savePoshAction.bind(null, chosen.id)} submit="Save the committee" className="mt-3 grid gap-3">
                    <Field label="Members, one per line" hint="Name | role (presiding, member or external) | woman or man | phone or email | term end date (optional)">
                      <textarea className="input font-mono text-xs" name="members" rows={7} defaultValue={membersToText(detail.members)} placeholder={"Meera Rao | presiding | woman | 9845000001 | 2029-03-31\nKaran Shah | member | man | karan@client.example\nAsha Trust | external | woman | 9845000002"} />
                    </Field>
                    <Field label="Committee formed on" hint="Optional"><input className="input" type="date" name="formedOn" defaultValue={detail.committee?.formedOn ? isoDate(detail.committee.formedOn) : ""} /></Field>
                  </ActionForm>
                </details>
              )}
            </Card>
          </div>

          <div className="grid content-start gap-5">
            <Card>
              <h2 className="h-section mb-1">Annual report</h2>
              {detail.due ? (
                <p className="mb-3 text-sm"><Badge tone={DUE_TONE[detail.due.status]}>{DUE_LABEL[detail.due.status]}</Badge> The report for {detail.due.year} is due by {fmtDate(detail.due.dueOn)}{detail.due.daysLeft >= 0 ? ` (${detail.due.daysLeft} days)` : ` (${-detail.due.daysLeft} days ago)`}.</p>
              ) : <p className="dim mb-3 text-sm">{detail.committee || detail.headcount >= 10 ? "Every report up to now is recorded." : "Not needed with fewer than 10 people."}</p>}
              <Notice>The usual date is 31 January for the previous calendar year, filed with the District Officer. Some districts ask for a different date or form: check with the district office.</Notice>
              {detail.reports.length > 0 && (
                <ul className="mt-3 grid gap-1 text-sm">{detail.reports.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2"><span>{r.year}: filed {fmtDate(r.filedOn)}{r.note ? ` · ${r.note}` : ""}</span>{canManage && <form action={unfileReportAction.bind(null, chosen.id, r.year)}><button className="faint text-xs underline" type="submit">Remove</button></form>}</li>
                ))}</ul>
              )}
              {canManage && (
                <ActionForm action={fileReportAction.bind(null, chosen.id)} submit="Record a filed report" className="mt-4 grid gap-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Report for the year"><input className="input" name="year" inputMode="numeric" required defaultValue={detail.due ? String(detail.due.year) : String(today.getUTCFullYear() - 1)} /></Field>
                    <Field label="Filed on"><input className="input" type="date" name="filedOn" required defaultValue={isoDate(today)} /></Field>
                  </div>
                  <Field label="Note (optional)"><input className="input" name="note" maxLength={300} placeholder="Nil complaints; filed with the District Officer" /></Field>
                </ActionForm>
              )}
            </Card>
          </div>
        </div>
      )}
    </>
  );
}
