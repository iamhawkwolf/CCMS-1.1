import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { clientScope, requireStaff } from "@/lib/auth/context";
import { Badge, ButtonLink, Card, Empty, PageHeader, fmtDate } from "@/components/ui";

export const metadata: Metadata = { title: "Documents" };

export default async function DocumentsPage({ searchParams }: { searchParams: Promise<{ client?: string }> }) {
  const ctx = await requireStaff();
  const { client } = await searchParams;
  const clients = await db.client.findMany({ where: clientScope(ctx), orderBy: { name: "asc" }, select: { id: true, name: true } });
  const chosen = clients.find((c) => c.id === client);
  const docs = await db.generatedDoc.findMany({
    where: { consultancyId: ctx.consultancyId, clientId: chosen ? chosen.id : { in: clients.map((c) => c.id) } },
    orderBy: { createdAt: "desc" },
    take: 100,
    include: { client: { select: { name: true } }, version: { select: { version: true } }, template: { select: { name: true } }, links: { select: { expiresAt: true, revokedAt: true } } },
  });
  const creators = new Map((await db.user.findMany({ where: { id: { in: [...new Set(docs.map((d) => d.createdById))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const now = Date.now();

  return (
    <>
      <PageHeader eyebrow="Documents" title="Letters and documents">
        <ButtonLink href="/app/documents/new" primary>Make a letter</ButtonLink>
      </PageHeader>
      <nav className="tabs mb-5" aria-label="Documents">
        <Link href="/app/documents" className="tab" aria-current="page">Documents</Link>
        <Link href="/app/templates" className="tab">Templates</Link>
      </nav>
      <div className="mb-4 flex flex-wrap gap-2">
        <Link href="/app/documents" className="chip" aria-current={!chosen ? "true" : undefined}>All clients</Link>
        {clients.map((c) => <Link key={c.id} href={`/app/documents?client=${c.id}`} className="chip" aria-current={chosen?.id === c.id ? "true" : undefined}>{c.name}</Link>)}
      </div>
      {docs.length === 0 ? (
        <Empty title="No letters yet" hint="Pick a template and a client, fill in the details, and the PDF is made with your letterhead and signature." action={<ButtonLink href="/app/documents/new" primary>Make a letter</ButtonLink>} />
      ) : (
        <Card>
          <table className="table">
            <thead><tr><th>Document</th><th>Client</th><th>Template</th><th>Made</th><th>By</th><th>Shared</th></tr></thead>
            <tbody>
              {docs.map((d) => {
                const live = d.links.filter((l) => !l.revokedAt && l.expiresAt.getTime() > now).length;
                return (
                  <tr key={d.id}>
                    <td><Link href={`/app/documents/${d.id}`} className="font-semibold">{d.title}</Link></td>
                    <td>{d.client.name}</td>
                    <td>{d.template.name} <span className="faint">v{d.version.version}</span></td>
                    <td>{fmtDate(d.createdAt)}</td>
                    <td>{creators.get(d.createdById) ?? ""}</td>
                    <td>{live > 0 ? <Badge tone="blue">{live} live link{live === 1 ? "" : "s"}</Badge> : <span className="faint">Not shared</span>}</td>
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
