import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { KIND_LABEL } from "@/lib/docs/starters";
import { parseBlocks } from "@/lib/docs/blocks";
import { sampleData } from "@/lib/docs/fields";
import { renderText, usedFields } from "@/lib/docs/template";
import { BlocksPreview } from "@/components/blocks-preview";
import { TemplateEditor } from "@/components/template-editor";
import { Badge, ButtonLink, Card, PageHeader, fmtDate } from "@/components/ui";
import { restoreVersionAction, saveTemplateAction, setArchivedAction } from "../actions";

export const metadata: Metadata = { title: "Template" };

export default async function TemplatePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ v?: string; restored?: string; error?: string }> }) {
  const ctx = await requireStaff();
  const [{ id }, { v, restored, error }] = await Promise.all([params, searchParams]);
  const t = await db.docTemplate.findFirst({ where: { id, consultancyId: ctx.consultancyId }, include: { versions: { orderBy: { version: "desc" } }, _count: { select: { documents: true } } } });
  if (!t) notFound();
  const canEdit = can(ctx.role, "templates.manage") && !t.archivedAt;
  const current = t.versions.find((x) => x.version === t.currentVersion)!;
  const viewing = v ? t.versions.find((x) => x.version === Number(v)) : undefined;
  const old = viewing && viewing.version !== t.currentVersion ? viewing : undefined;
  const oldPreview = old ? (() => { const data = sampleData(usedFields(old.title, old.body).map((u) => u.path)); return { title: renderText(old.title, data).text, blocks: parseBlocks(renderText(old.body, data).text) }; })() : null;

  return (
    <>
      <PageHeader eyebrow={KIND_LABEL[t.kind]} title={t.name} back="/app/templates">
        <Badge tone="blue">Version {t.currentVersion}</Badge>
        {t.archivedAt && <Badge tone="dim">Archived</Badge>}
        {!t.archivedAt && <ButtonLink href={`/app/documents/new?template=${t.id}`} primary>Make a letter</ButtonLink>}
        {can(ctx.role, "templates.manage") && <form action={setArchivedAction.bind(null, t.id, !t.archivedAt)}><button className="btn btn-sm" type="submit">{t.archivedAt ? "Restore from archive" : "Archive"}</button></form>}
      </PageHeader>
      {error && <p role="alert" className="badge b-red mb-4" style={{ textTransform: "none" }}>{error}</p>}
      {restored && <p role="status" className="badge b-green mb-4" style={{ textTransform: "none" }}>Version {restored} was restored as version {t.currentVersion}.</p>}
      {!can(ctx.role, "templates.manage") && <p className="dim mb-4 text-sm">Only an admin can change templates. You can use this one to make letters.</p>}

      <div className="grid gap-5 xl:grid-cols-[1fr_16rem]">
        <TemplateEditor key={`${t.id}-${t.currentVersion}`} action={saveTemplateAction.bind(null, t.id)} initial={{ name: t.name, title: current.title, body: current.body }} canEdit={canEdit} />

        <Card className="content-start">
          <h2 className="h-section">Versions</h2>
          <p className="dim mb-3 mt-1 text-xs">Each save is a new version. {t._count.documents} letter{t._count.documents === 1 ? "" : "s"} made from this template so far; each keeps the version it used.</p>
          <ol className="grid gap-2 text-sm">
            {t.versions.map((x) => (
              <li key={x.id} className="glass-flat px-3 py-2">
                <div className="flex items-center justify-between gap-2">
                  <Link href={x.version === t.currentVersion ? `/app/templates/${t.id}` : `/app/templates/${t.id}?v=${x.version}`} className="font-semibold">Version {x.version}</Link>
                  {x.version === t.currentVersion && <Badge tone="green">Current</Badge>}
                </div>
                <div className="faint text-xs">{fmtDate(x.createdAt)}{x.note ? ` · ${x.note}` : ""}</div>
              </li>
            ))}
          </ol>
        </Card>
      </div>

      {old && oldPreview && (
        <Card className="mt-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="h-section">Version {old.version} <span className="faint text-sm font-normal">· {fmtDate(old.createdAt)}{old.note ? ` · ${old.note}` : ""}</span></h2>
            {can(ctx.role, "templates.manage") && !t.archivedAt && <form action={restoreVersionAction.bind(null, t.id, old.version)}><button className="btn btn-sm" type="submit">Restore this version</button></form>}
          </div>
          <div className="glass-flat p-5">
            <div className="mb-3 text-center text-base font-bold">{oldPreview.title}</div>
            <BlocksPreview blocks={oldPreview.blocks} />
          </div>
          <details className="mt-3 text-sm"><summary className="cursor-pointer font-semibold">Show the text of this version</summary><pre className="glass-flat mt-2 overflow-x-auto p-3 text-xs">{old.body}</pre></details>
        </Card>
      )}
    </>
  );
}
