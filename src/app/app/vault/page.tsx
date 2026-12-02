import type { Metadata } from "next";
import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { clientScope, requireStaff } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { moduleOn } from "@/lib/hr/gate";
import { istToday } from "@/lib/time";
import { CATEGORIES, CATEGORY_LABEL, expiryState, isCategory } from "@/lib/vault/rules";
import { staffDocWhere } from "@/lib/vault/service";
import { ModuleOff, PeopleTabs } from "@/components/people-tabs";
import { VaultUpload } from "@/components/vault-upload";
import { Badge, Card, Empty, PageHeader, fmtDate } from "@/components/ui";
import { purgeAction, restoreAction, uploadDocAction } from "./actions";

export const metadata: Metadata = { title: "Document vault" };

export default async function VaultPage({ searchParams }: { searchParams: Promise<{ client?: string; cat?: string; q?: string; bin?: string; expiring?: string }> }) {
  const ctx = await requireStaff();
  if (!(await moduleOn(ctx, "document_vault"))) return <ModuleOff name="The document vault" />;
  const sp = await searchParams;
  const canManage = can(ctx.role, "vault.manage");
  const clients = await db.client.findMany({ where: { ...clientScope(ctx), active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const chosen = clients.find((c) => c.id === sp.client);
  const bin = sp.bin === "1";
  const today = istToday(new Date());
  const soon = new Date(today.getTime() + 30 * 86_400_000);

  const where: Prisma.VaultDocWhereInput = staffDocWhere(ctx, {
    deletedAt: bin ? { not: null } : null,
    ...(chosen ? { clientId: chosen.id } : {}),
    ...(sp.cat && isCategory(sp.cat) ? { category: sp.cat } : {}),
    ...(sp.q?.trim() ? { title: { contains: sp.q.trim(), mode: "insensitive" } } : {}),
    ...(sp.expiring === "1" ? { expiresOn: { not: null, lte: soon } } : {}),
  });
  const [docs, employees] = await Promise.all([
    db.vaultDoc.findMany({ where, orderBy: sp.expiring === "1" ? { expiresOn: "asc" } : { updatedAt: "desc" }, take: 200, include: { client: { select: { name: true } }, employee: { select: { name: true } } } }),
    chosen ? db.employee.findMany({ where: { clientId: chosen.id, status: { not: "EXITED" } }, orderBy: { name: "asc" }, select: { id: true, name: true } }) : Promise.resolve([]),
  ]);
  const qs = (o: Record<string, string | undefined>) => { const p = new URLSearchParams(Object.entries({ client: sp.client, cat: sp.cat, ...o }).filter((e): e is [string, string] => !!e[1])); return `/app/vault${p.size ? `?${p}` : ""}`; };

  return (
    <>
      <PageHeader eyebrow="People" title="Document vault" />
      <PeopleTabs ctx={ctx} active="vault" />
      <div className="mb-3 flex flex-wrap gap-2">
        <Link href={qs({ client: undefined, bin: undefined })} className="chip" aria-current={!chosen ? "true" : undefined}>All clients</Link>
        {clients.map((c) => <Link key={c.id} href={qs({ client: c.id })} className="chip" aria-current={chosen?.id === c.id ? "true" : undefined}>{c.name}</Link>)}
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Link href={qs({ cat: undefined })} className="chip" aria-current={!sp.cat ? "true" : undefined}>All categories</Link>
        {CATEGORIES.map((c) => <Link key={c} href={qs({ cat: c })} className="chip" aria-current={sp.cat === c ? "true" : undefined}>{CATEGORY_LABEL[c]}</Link>)}
        <span className="mx-1 faint">|</span>
        <Link href={qs({ expiring: sp.expiring === "1" ? undefined : "1" })} className="chip" aria-current={sp.expiring === "1" ? "true" : undefined}>Expiring in 30 days</Link>
        <Link href={qs({ bin: bin ? undefined : "1" })} className="chip" aria-current={bin ? "true" : undefined}>Bin</Link>
      </div>
      <form className="mb-4 flex gap-2" action="/app/vault">
        {chosen && <input type="hidden" name="client" value={chosen.id} />}
        <input className="input" style={{ maxWidth: "18rem" }} name="q" placeholder="Search titles" defaultValue={sp.q ?? ""} aria-label="Search titles" />
        <button className="btn btn-sm" type="submit">Search</button>
      </form>

      {canManage && !bin && (
        <Card className="mb-5">
          {chosen ? (
            <details><summary className="h-section cursor-pointer">Upload to {chosen.name}</summary><div className="mt-3"><VaultUpload action={uploadDocAction.bind(null, chosen.id, null)} employees={employees} /></div></details>
          ) : <p className="dim text-sm">Choose a client above to upload a document into its folder.</p>}
        </Card>
      )}

      {docs.length === 0 ? (
        <Empty title={bin ? "The bin is empty" : "No documents here"} hint={bin ? "Documents you move to the bin wait here until you restore or delete them." : "Contracts, policies, ID proofs, letters and statutory papers kept per client and per employee. Pick a client to add the first one."} />
      ) : (
        <Card>
          <table className="table">
            <thead><tr><th>Document</th><th>Client</th><th>For</th><th>Category</th><th>Expires</th><th>Version</th><th>{bin ? "Binned" : "Updated"}</th>{bin && <th />}</tr></thead>
            <tbody>
              {docs.map((d) => {
                const st = expiryState(d.expiresOn, today);
                return (
                  <tr key={d.id}>
                    <td><Link href={`/app/vault/${d.id}`} className="font-semibold">{d.title}</Link>{d.clientVisible && <> <Badge tone="blue">Client can see</Badge></>}</td>
                    <td>{d.client.name}</td><td>{d.employee?.name ?? <span className="faint">Company</span>}</td><td>{CATEGORY_LABEL[d.category]}</td>
                    <td>{d.expiresOn ? <>{fmtDate(d.expiresOn)} {st === "expired" ? <Badge tone="red">Expired</Badge> : st === "soon" ? <Badge tone="red">Soon</Badge> : null}</> : <span className="faint">-</span>}</td>
                    <td>v{d.currentVersion}</td><td>{fmtDate(bin ? d.deletedAt : d.updatedAt)}</td>
                    {bin && <td className="flex gap-2">{canManage && <form action={restoreAction.bind(null, d.id)}><button className="btn btn-sm" type="submit">Restore</button></form>}{can(ctx.role, "vault.purge") && <form action={purgeAction.bind(null, d.id)}><button className="btn btn-sm btn-danger" type="submit">Delete for good</button></form>}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}
    </>
  );
}
