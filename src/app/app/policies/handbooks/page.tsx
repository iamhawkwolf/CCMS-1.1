import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { clientScope, requireStaff } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { moduleOn } from "@/lib/hr/gate";
import { isoDate } from "@/lib/hr/dates";
import { istToday } from "@/lib/time";
import { ActionForm } from "@/components/action-form";
import { ModuleOff, PeopleTabs } from "@/components/people-tabs";
import { PolicyTabs } from "@/components/policy-tabs";
import { Badge, Card, Empty, Field, PageHeader, fmtDate } from "@/components/ui";
import { createHandbookAction } from "../actions";

export const metadata: Metadata = { title: "Handbooks" };

export default async function HandbooksPage({ searchParams }: { searchParams: Promise<{ client?: string }> }) {
  const ctx = await requireStaff();
  if (!(await moduleOn(ctx, "policies"))) return <ModuleOff name="Policies and handbook" />;
  const sp = await searchParams;
  const canManage = can(ctx.role, "employees.manage");
  const [clients, handbooks] = await Promise.all([
    db.client.findMany({ where: { ...clientScope(ctx), active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.handbook.findMany({ where: { archivedAt: null, client: clientScope(ctx) }, orderBy: [{ client: { name: "asc" } }, { title: "asc" }], include: { client: { select: { name: true } }, versions: { orderBy: { version: "desc" }, take: 1, select: { version: true, effectiveFrom: true, allReviewed: true } } } }),
  ]);
  const chosen = clients.find((c) => c.id === sp.client) ?? null;
  const policies = chosen ? await db.policy.findMany({ where: { clientId: chosen.id, archivedAt: null, client: clientScope(ctx) }, orderBy: { title: "asc" }, include: { versions: { orderBy: { version: "desc" }, take: 1, select: { version: true } } } }) : [];

  return (
    <>
      <PageHeader eyebrow="People" title="Handbooks" />
      <PeopleTabs ctx={ctx} active="policies" />
      <PolicyTabs active="handbooks" />

      <div className="grid gap-5 xl:grid-cols-[3fr_2fr]">
        <Card>
          <h2 className="h-section mb-3">Handbooks</h2>
          {handbooks.length === 0 ? <Empty title="No handbook yet" hint="A handbook gathers a client's policies into one document with a contents page." /> : (
            <table className="table">
              <thead><tr><th>Handbook</th><th>Client</th><th>Edition</th><th>Effective from</th><th>Wording</th><th /></tr></thead>
              <tbody>
                {handbooks.map((h) => (
                  <tr key={h.id}>
                    <td className="font-semibold"><Link href={`/app/policies/handbooks/${h.id}`}>{h.title}</Link></td><td>{h.client.name}</td><td>{h.versions[0]?.version}</td><td>{fmtDate(h.versions[0]?.effectiveFrom)}</td>
                    <td><Badge tone={h.versions[0]?.allReviewed ? "green" : "red"}>{h.versions[0]?.allReviewed ? "All checked" : "Not all checked"}</Badge></td>
                    <td className="text-right"><Link className="btn btn-sm" href={`/app/policies/handbooks/${h.id}`}>Open</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        {canManage && (
          <Card>
            <h2 className="h-section mb-1">Make a handbook</h2>
            <form method="get" className="mb-3 flex flex-wrap items-end gap-2">
              <Field label="Client"><select className="input" name="client" defaultValue={chosen?.id ?? ""}><option value="" disabled>Choose…</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
              <button className="btn btn-sm" type="submit">Choose</button>
            </form>
            {chosen && (policies.length === 0 ? <p className="faint text-sm">{chosen.name} has no policies yet. Make some first.</p> : (
              <ActionForm action={createHandbookAction} submit="Make the handbook" className="grid gap-3">
                <input type="hidden" name="clientId" value={chosen.id} />
                <Field label="Name"><input className="input" name="title" required maxLength={120} defaultValue={`${chosen.name} employee handbook`} /></Field>
                <fieldset className="grid gap-1 text-sm"><legend className="faint mb-1 text-xs">Policies to include, in this order</legend>
                  {policies.map((p) => <label key={p.id} className="flex items-center gap-2"><input type="checkbox" name="policy" value={p.id} defaultChecked /> {p.title} <span className="faint text-xs">version {p.versions[0]?.version}</span></label>)}
                </fieldset>
                <Field label="Welcome note (optional)" hint="A few lines before the contents page"><textarea className="input" name="intro" rows={3} maxLength={3000} /></Field>
                <Field label="Takes effect on"><input className="input" type="date" name="effectiveFrom" required defaultValue={isoDate(istToday(new Date()))} /></Field>
              </ActionForm>
            ))}
          </Card>
        )}
      </div>
    </>
  );
}
