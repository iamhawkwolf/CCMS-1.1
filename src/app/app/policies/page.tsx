import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { clientScope, requireStaff } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { moduleOn } from "@/lib/hr/gate";
import { ackSummary, reviewState } from "@/lib/hr/policy";
import { POLICY_TEMPLATES } from "@/lib/hr/policy-templates";
import { recentIssues } from "@/lib/hr/policy-service";
import { istToday } from "@/lib/time";
import { ModuleOff, PeopleTabs } from "@/components/people-tabs";
import { PolicyTabs } from "@/components/policy-tabs";
import { Badge, Card, Empty, Field, PageHeader, fmtDate } from "@/components/ui";

export const metadata: Metadata = { title: "Policies" };

export default async function PoliciesPage() {
  const ctx = await requireStaff();
  if (!(await moduleOn(ctx, "policies"))) return <ModuleOff name="Policies and handbook" />;
  const canManage = can(ctx.role, "employees.manage");
  const today = istToday(new Date());
  const [clients, policies, issues] = await Promise.all([
    db.client.findMany({ where: { ...clientScope(ctx), active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.policy.findMany({ where: { archivedAt: null, client: clientScope(ctx) }, orderBy: [{ client: { name: "asc" } }, { title: "asc" }], include: { client: { select: { name: true } }, versions: { orderBy: { version: "desc" }, take: 1, select: { version: true, effectiveFrom: true, reviewedOn: true } } } }),
    recentIssues(db, ctx, 8),
  ]);

  return (
    <>
      <PageHeader eyebrow="People" title="Policies" />
      <PeopleTabs ctx={ctx} active="policies" />
      <PolicyTabs active="policies" />

      <Card className="mb-5">
        <h2 className="h-section mb-1">Policies you have made</h2>
        <p className="dim mb-3 text-sm">Each policy is kept per client, with every version and its effective date.</p>
        {policies.length === 0 ? <Empty title="No policies yet" hint="Choose a template below, pick a client and fill in a few details." /> : (
          <table className="table">
            <thead><tr><th>Policy</th><th>Client</th><th>Version</th><th>Effective from</th><th>Wording</th><th /></tr></thead>
            <tbody>
              {policies.map((p) => {
                const v = p.versions[0];
                const rv = reviewState(v?.reviewedOn ? v.reviewedOn.toISOString().slice(0, 10) : null, today);
                return (
                  <tr key={p.id}>
                    <td className="font-semibold"><Link href={`/app/policies/${p.id}`}>{p.title}</Link></td><td>{p.client.name}</td><td>{v?.version}</td><td>{fmtDate(v?.effectiveFrom)}</td>
                    <td><Badge tone={rv.tone}>{rv.state === "needed" ? "Not checked by a lawyer" : rv.state === "due" ? "Check again" : "Checked"}</Badge></td>
                    <td className="text-right"><Link className="btn btn-sm" href={`/app/policies/${p.id}`}>Open</Link></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>

      <Card className="mb-5">
        <h2 className="h-section mb-1">Starter templates</h2>
        <p className="dim mb-3 text-sm">Plain starting wording for Indian workplaces. Fill in the client's details and a PDF is made on your letterhead.</p>
        <ul className="grid gap-3 md:grid-cols-2">
          {POLICY_TEMPLATES.map((t) => {
            const rv = reviewState(t.reviewedOn, today);
            return (
              <li key={t.key} className="glass-flat p-4">
                <div className="flex flex-wrap items-center justify-between gap-2"><strong>{t.name}</strong><Badge tone={rv.tone}>{rv.label}</Badge></div>
                <p className="dim mt-1 text-sm">{t.summary}</p>
                {canManage && clients.length > 0 && (
                  <form action="/app/policies/new" method="get" className="mt-3 flex flex-wrap items-end gap-2">
                    <input type="hidden" name="template" value={t.key} />
                    <Field label="Client"><select className="input" name="client" required>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
                    <button className="btn btn-sm btn-primary" type="submit">Make this policy</button>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
        <p className="faint mt-3 text-xs">These templates are starting points, not legal advice. Have a lawyer check the wording before it is used with a client's employees.</p>
      </Card>

      <Card>
        <h2 className="h-section mb-3">Sent for acknowledgement</h2>
        {issues.length === 0 ? <p className="faint text-sm">Nothing sent yet. Open a policy and choose "Send to employees".</p> : (
          <table className="table">
            <thead><tr><th>What</th><th>Client</th><th>Sent</th><th>Acknowledged</th><th /></tr></thead>
            <tbody>
              {issues.map((i) => {
                const s = ackSummary(i.acks);
                return (
                  <tr key={i.id}>
                    <td className="font-semibold">{i.title}</td><td>{i.client.name}</td><td>{fmtDate(i.createdAt)}{i.closedAt ? " · closed" : i.expiresAt < new Date() ? " · expired" : ""}</td>
                    <td><Badge tone={s.done === s.total ? "green" : "blue"}>{s.done} of {s.total}</Badge></td>
                    <td className="text-right"><Link className="btn btn-sm" href={`/app/policies/issues/${i.id}`}>Who has and has not</Link></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}
