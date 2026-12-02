import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { moduleOn } from "@/lib/hr/gate";
import { isoDate } from "@/lib/hr/dates";
import { handbookFull } from "@/lib/hr/policy-service";
import { istToday } from "@/lib/time";
import { ActionForm } from "@/components/action-form";
import { ModuleOff, PeopleTabs } from "@/components/people-tabs";
import { PolicyTabs } from "@/components/policy-tabs";
import { SendForAck } from "@/components/policy-send";
import { Badge, Card, Field, PageHeader, fmtDate } from "@/components/ui";
import { addHandbookVersionAction, sendAckAction } from "../../actions";

export const metadata: Metadata = { title: "Handbook" };

interface Item { policyId: string; title: string; version: number; effectiveFrom: string }

export default async function HandbookPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStaff();
  const { id } = await params;
  const h = await handbookFull(db, ctx, id);
  if (!h || !h.versions[0]) notFound();
  if (!(await moduleOn(ctx, "policies", h.clientId))) return <ModuleOff name="Policies and handbook" />;
  const canManage = can(ctx.role, "employees.manage");
  const cur = h.versions[0];
  const items = (Array.isArray(cur.items) ? cur.items : []) as unknown as Item[];
  const policies = await db.policy.findMany({ where: { clientId: h.clientId, archivedAt: null, client: { id: h.clientId } }, orderBy: { title: "asc" }, include: { versions: { orderBy: { version: "desc" }, take: 1, select: { version: true } } } });
  const inBook = new Map(items.map((i, n) => [i.policyId, n]));
  const ordered = [...policies].sort((a, b) => (inBook.get(a.id) ?? 999) - (inBook.get(b.id) ?? 999) || a.title.localeCompare(b.title));
  const file = (v: string) => `/app/policies/file?kind=handbook&v=${v}`;
  // Policies that moved on since this edition was made.
  const stale = items.filter((i) => { const p = policies.find((x) => x.id === i.policyId); return p && (p.versions[0]?.version ?? i.version) !== i.version; });

  return (
    <>
      <PageHeader eyebrow={`${h.client.name} · Handbook`} title={h.title} back="/app/policies/handbooks">
        <Badge tone="blue">Edition {cur.version}</Badge>
        <Badge tone={cur.allReviewed ? "green" : "red"}>{cur.allReviewed ? "All wording checked" : "Legal review needed before client use"}</Badge>
      </PageHeader>
      <PeopleTabs ctx={ctx} active="policies" />
      <PolicyTabs active="handbooks" />

      <div className="grid gap-5 xl:grid-cols-[3fr_2fr]">
        <div className="grid content-start gap-5">
          <Card>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
              <h2 className="h-section">Contents of edition {cur.version}</h2>
              <a className="btn btn-sm btn-primary" href={file(cur.id)} target="_blank" rel="noreferrer">Open the PDF</a>
            </div>
            <ol className="grid gap-1 text-sm">{items.map((i, n) => <li key={i.policyId}>{n + 1}. <Link className="underline" href={`/app/policies/${i.policyId}`}>{i.title}</Link> <span className="faint text-xs">version {i.version}, effective {fmtDate(new Date(`${i.effectiveFrom}T00:00:00.000Z`))}</span></li>)}</ol>
            <p className="faint mt-2 text-xs">Takes effect {fmtDate(cur.effectiveFrom)}. Each policy starts on a new page after a contents page.</p>
            {stale.length > 0 && <p className="mt-3 text-sm"><Badge tone="blue">Out of date</Badge> <span className="dim">{stale.map((s) => s.title).join(", ")} {stale.length === 1 ? "has" : "have"} a newer version. Make a new edition to include {stale.length === 1 ? "it" : "them"}.</span></p>}
          </Card>

          {canManage && !h.archivedAt && (
            <Card>
              <h2 className="h-section mb-1">Make a new edition</h2>
              <p className="dim mb-3 text-sm">Uses the latest version of each policy you tick. Earlier editions stay on record.</p>
              <ActionForm action={addHandbookVersionAction.bind(null, h.id, h.clientId)} submit="Save as a new edition" className="grid gap-3">
                <Field label="Name"><input className="input" name="title" required maxLength={120} defaultValue={h.title} /></Field>
                <fieldset className="grid gap-1 text-sm"><legend className="faint mb-1 text-xs">Policies to include, in this order</legend>
                  {ordered.map((p) => <label key={p.id} className="flex items-center gap-2"><input type="checkbox" name="policy" value={p.id} defaultChecked={inBook.has(p.id)} /> {p.title} <span className="faint text-xs">version {p.versions[0]?.version}</span></label>)}
                </fieldset>
                <Field label="Welcome note (optional)"><textarea className="input" name="intro" rows={3} maxLength={3000} defaultValue={cur.intro ?? ""} /></Field>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Takes effect on"><input className="input" type="date" name="effectiveFrom" required defaultValue={isoDate(istToday(new Date()))} /></Field>
                  <Field label="What changed"><input className="input" name="note" maxLength={300} /></Field>
                </div>
              </ActionForm>
            </Card>
          )}

          <Card>
            <h2 className="h-section mb-3">Edition history</h2>
            <table className="table">
              <thead><tr><th>Edition</th><th>Takes effect</th><th>Saved</th><th>What changed</th><th /></tr></thead>
              <tbody>
                {h.versions.map((v) => (
                  <tr key={v.id}><td className="font-semibold">{v.version}</td><td>{fmtDate(v.effectiveFrom)}</td><td>{fmtDate(v.createdAt)}</td><td>{v.note ?? ""}</td><td className="text-right"><a className="underline" href={file(v.id)} target="_blank" rel="noreferrer">PDF</a></td></tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>

        <Card>
          <h2 className="h-section mb-3">Send to employees</h2>
          <SendForAck action={sendAckAction.bind(null, "handbook", cur.id, h.clientId)} reviewed={cur.allReviewed} issues={cur.issues} canManage={canManage} noun="handbook" />
        </Card>
      </div>
    </>
  );
}
