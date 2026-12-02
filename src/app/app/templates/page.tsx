import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { KIND_LABEL } from "@/lib/docs/starters";
import { Badge, ButtonLink, Card, Empty, PageHeader, fmtDate } from "@/components/ui";
import { addStarterTemplates } from "./actions";

export const metadata: Metadata = { title: "Templates" };

export default async function TemplatesPage({ searchParams }: { searchParams: Promise<{ added?: string; archived?: string }> }) {
  const ctx = await requireStaff();
  const { added, archived } = await searchParams;
  const showArchived = archived === "1";
  const canEdit = can(ctx.role, "templates.manage");
  const templates = await db.docTemplate.findMany({
    where: { consultancyId: ctx.consultancyId, ...(showArchived ? {} : { archivedAt: null }) },
    orderBy: [{ kind: "asc" }, { name: "asc" }],
    include: { _count: { select: { documents: true } }, versions: { orderBy: { version: "desc" }, take: 1, select: { createdAt: true, title: true } } },
  });

  return (
    <>
      <PageHeader eyebrow="Documents" title="Letter templates">
        {canEdit && <form action={addStarterTemplates}><button className="btn btn-sm" type="submit">Add the starter set</button></form>}
        {canEdit && <ButtonLink href="/app/templates/new" primary>New template</ButtonLink>}
      </PageHeader>
      <nav className="tabs mb-5" aria-label="Documents">
        <Link href="/app/documents" className="tab">Documents</Link>
        <Link href="/app/templates" className="tab" aria-current="page">Templates</Link>
      </nav>
      {added !== undefined && <p role="status" className="badge b-green mb-4" style={{ textTransform: "none" }}>{Number(added) > 0 ? `Added ${added} starter template${added === "1" ? "" : "s"}.` : "You already have every starter template."}</p>}
      <p className="dim mb-4 max-w-3xl text-sm">The starter wordings are conventional examples, not legal advice. Have a lawyer or company secretary review them before they go to a client. Editing a template never changes letters already made: each letter keeps the version it used.</p>

      {templates.length === 0 ? (
        <Empty title="No templates yet" hint="The starter set adds an offer letter, appointment letter, experience certificate, relieving letter, warning letter and salary revision letter." action={canEdit ? <form action={addStarterTemplates}><button className="btn btn-primary" type="submit">Add the starter set</button></form> : undefined} />
      ) : (
        <Card>
          <table className="table">
            <thead><tr><th>Template</th><th>Kind</th><th>Version</th><th>Last changed</th><th>Letters made</th><th /></tr></thead>
            <tbody>
              {templates.map((t) => (
                <tr key={t.id}>
                  <td><Link href={`/app/templates/${t.id}`} className="font-semibold">{t.name}</Link>{t.archivedAt && <> <Badge tone="dim">Archived</Badge></>}<div className="faint text-xs">{t.versions[0]?.title}</div></td>
                  <td>{KIND_LABEL[t.kind]}</td>
                  <td>v{t.currentVersion}</td>
                  <td>{t.versions[0] ? fmtDate(t.versions[0].createdAt) : ""}</td>
                  <td>{t._count.documents}</td>
                  <td>{!t.archivedAt && <ButtonLink href={`/app/documents/new?template=${t.id}`}>Make a letter</ButtonLink>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      <p className="mt-4 text-sm"><Link href={showArchived ? "/app/templates" : "/app/templates?archived=1"} className="gradient-text font-semibold">{showArchived ? "Hide archived templates" : "Show archived templates"}</Link></p>
    </>
  );
}
