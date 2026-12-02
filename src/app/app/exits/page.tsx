import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { clientScope, requireStaff } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { moduleOn } from "@/lib/hr/gate";
import { EXIT_KIND_LABEL, exitStage } from "@/lib/hr/exit";
import { attritionOverview, exitScope } from "@/lib/hr/exit-service";
import { employeeScope } from "@/lib/hr/service";
import { isoDate } from "@/lib/hr/dates";
import { istToday } from "@/lib/time";
import { ActionForm } from "@/components/action-form";
import { ExitFields } from "@/components/exit-fields";
import { ModuleOff, PeopleTabs } from "@/components/people-tabs";
import { Badge, Card, Empty, Field, PageHeader, fmtDate } from "@/components/ui";
import { startExitAction } from "./actions";

export const metadata: Metadata = { title: "Exits" };

export default async function ExitsPage() {
  const ctx = await requireStaff();
  if (!(await moduleOn(ctx, "exit"))) return <ModuleOff name="Exit and full and final" />;
  const canManage = can(ctx.role, "employees.manage");
  const today = istToday(new Date());
  const [open, done, people, overview, clients] = await Promise.all([
    db.exitCase.findMany({ where: { state: "OPEN", ...exitScope(ctx) }, orderBy: { lastWorkingOn: "asc" }, include: { employee: { select: { id: true, name: true, designation: true, client: { select: { name: true } } } }, fnf: { select: { status: true } } } }),
    db.exitCase.findMany({ where: { state: "COMPLETED", ...exitScope(ctx) }, orderBy: { completedAt: "desc" }, take: 25, include: { employee: { select: { id: true, name: true, client: { select: { name: true } } } } } }),
    canManage ? db.employee.findMany({ where: { ...employeeScope(ctx), status: { in: ["ACTIVE", "ONBOARDING"] } }, orderBy: [{ name: "asc" }], take: 500, select: { id: true, name: true, empCode: true, client: { select: { name: true } } } }) : Promise.resolve([]),
    attritionOverview(db, ctx, today),
    db.client.findMany({ where: clientScope(ctx), select: { id: true, name: true } }),
  ]);
  const clientName = new Map(clients.map((c) => [c.id, c.name]));
  const maxMove = Math.max(1, ...overview.monthly.map((m) => Math.max(m.joined, m.left)));

  return (
    <>
      <PageHeader eyebrow="People" title="Exits" />
      <PeopleTabs ctx={ctx} active="exits" />

      <div className="grid gap-5 xl:grid-cols-[3fr_2fr]">
        <div className="grid content-start gap-5">
          <Card>
            <h2 className="h-section mb-3">Leaving now</h2>
            {open.length === 0 ? <Empty title="No one is serving notice" hint="Log a resignation or termination to start the handover, the asset return and the full and final worksheet." /> : (
              <table className="table">
                <thead><tr><th>Name</th><th>Client</th><th>Kind</th><th>Last day</th><th>Full and final</th><th /></tr></thead>
                <tbody>
                  {open.map((c) => {
                    const st = exitStage(c.lastWorkingOn, today);
                    return (
                      <tr key={c.id}>
                        <td><Link href={`/app/employees/${c.employee.id}/exit`} className="font-semibold">{c.employee.name}</Link><div className="faint text-xs">{c.employee.designation ?? ""}</div></td>
                        <td>{c.employee.client.name}</td>
                        <td>{EXIT_KIND_LABEL[c.kind].split(" (")[0]}</td>
                        <td>{fmtDate(c.lastWorkingOn)} <Badge tone={st.tone}>{st.label}</Badge></td>
                        <td><Badge tone={c.fnf?.status === "APPROVED" ? "green" : c.fnf ? "blue" : "dim"}>{c.fnf?.status === "APPROVED" ? "Approved" : c.fnf ? "Draft" : "Not started"}</Badge></td>
                        <td className="text-right"><Link className="btn btn-sm" href={`/app/employees/${c.employee.id}/exit`}>Open</Link></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </Card>

          <Card>
            <h2 className="h-section mb-3">Recently left</h2>
            {done.length === 0 ? <p className="faint text-sm">No exits completed yet.</p> : (
              <table className="table">
                <thead><tr><th>Name</th><th>Client</th><th>Left on</th><th>Reason</th><th /></tr></thead>
                <tbody>
                  {done.map((c) => (
                    <tr key={c.id}>
                      <td className="font-semibold">{c.employee.name}</td><td>{c.employee.client.name}</td><td>{fmtDate(c.lastWorkingOn)}</td><td>{c.reasonCategory ?? c.reason}</td>
                      <td className="text-right"><Link className="btn btn-sm" href={`/app/employees/${c.employee.id}/exit`}>Open</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </div>

        <div className="grid content-start gap-5">
          {canManage && (
            <Card>
              <h2 className="h-section mb-1">Log an exit</h2>
              <p className="dim mb-3 text-sm">Starts the handover and asset lists and marks the person as on notice. You can withdraw it if they stay.</p>
              <ActionForm action={startExitAction.bind(null, null)} submit="Log the exit">
                <Field label="Employee"><select className="input" name="employeeId" required defaultValue=""><option value="" disabled>Choose…</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}{p.empCode ? ` (${p.empCode})` : ""} · {p.client.name}</option>)}</select></Field>
                <ExitFields today={isoDate(today)} />
              </ActionForm>
            </Card>
          )}

          <Card>
            <h2 className="h-section mb-1">Attrition, last 12 months</h2>
            <p className="dim mb-3 text-sm">{overview.overall.exits} left against an average of {overview.overall.average} people{overview.overall.ratePercent !== null ? `: ${overview.overall.ratePercent}%` : ""}. {overview.overall.voluntary} by their own choice, {overview.overall.involuntary} not.</p>
            <ul className="grid gap-1" aria-label="Joiners and leavers by month">
              {overview.monthly.map((m) => (
                <li key={m.month} className="flex items-center gap-2 text-xs">
                  <span className="faint w-16 shrink-0">{m.month}</span>
                  <span className="flex flex-1 flex-col gap-0.5">
                    <span style={{ width: `${(m.joined / maxMove) * 100}%`, minWidth: m.joined ? 4 : 0, height: 6, background: "var(--green, #3a9d6f)", borderRadius: 3 }} />
                    <span style={{ width: `${(m.left / maxMove) * 100}%`, minWidth: m.left ? 4 : 0, height: 6, background: "var(--red, #c4493a)", borderRadius: 3 }} />
                  </span>
                  <span className="w-14 shrink-0 text-right">+{m.joined} / −{m.left}</span>
                </li>
              ))}
            </ul>
            <p className="faint mt-2 text-xs">Green: joined. Red: left.</p>
            {overview.reasons.length > 0 && (
              <div className="mt-4">
                <div className="eyebrow mb-1">Why people left</div>
                <ul className="grid gap-1 text-sm">{overview.reasons.map((r) => <li key={r.reason} className="flex justify-between"><span>{r.reason}</span><span>{r.count}</span></li>)}</ul>
              </div>
            )}
            {overview.perClient.length > 1 && (
              <div className="mt-4">
                <div className="eyebrow mb-1">By client</div>
                <ul className="grid gap-1 text-sm">{overview.perClient.map((c) => <li key={c.clientId} className="flex justify-between"><span>{clientName.get(c.clientId) ?? "Client"}</span><span>{c.exits} left{c.ratePercent !== null ? ` · ${c.ratePercent}%` : ""}</span></li>)}</ul>
              </div>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
