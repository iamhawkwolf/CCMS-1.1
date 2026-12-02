import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { getClientFor, requireStaff } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { fieldDef } from "@/lib/docs/fields";
import { linkState } from "@/lib/docs/rules";
import { DocLinkForm } from "@/components/doc-link-form";
import { Badge, Card, Notice, PageHeader, fmtDate } from "@/components/ui";
import { createLinkAction, revokeLinkAction } from "../actions";

export const metadata: Metadata = { title: "Document" };

export default async function DocumentPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ warn?: string }> }) {
  const ctx = await requireStaff();
  const [{ id }, { warn }] = await Promise.all([params, searchParams]);
  const doc = await db.generatedDoc.findFirst({
    where: { id, consultancyId: ctx.consultancyId },
    include: { client: { select: { id: true, name: true } }, template: { select: { id: true, name: true } }, version: { select: { version: true } }, links: { orderBy: { createdAt: "desc" } } },
  });
  if (!doc || !(await getClientFor(ctx, doc.clientId))) notFound();
  const maker = await db.user.findUnique({ where: { id: doc.createdById }, select: { name: true } });
  const now = new Date();
  const canShare = can(ctx.role, "documents.create");
  const values = Object.entries(doc.values as Record<string, string>).filter(([, v]) => v);

  return (
    <>
      <PageHeader eyebrow={doc.client.name} title={doc.title} back="/app/documents">
        <a className="btn btn-sm" href={`/api/documents/${doc.id}?download=1`}>Download PDF</a>
      </PageHeader>
      {warn && <div className="mb-4"><Notice tone="red">{warn}</Notice></div>}
      <div className="grid gap-5 xl:grid-cols-[2fr_1fr]">
        <Card className="p-2">
          <iframe src={`/api/documents/${doc.id}`} title={doc.title} className="h-[44rem] w-full rounded-lg" style={{ border: 0, background: "var(--card)" }} />
        </Card>

        <div className="grid content-start gap-5">
          <Card>
            <h2 className="h-section">About this letter</h2>
            <dl className="mt-3 grid gap-2 text-sm">
              <div className="flex justify-between gap-3"><dt className="dim">Template</dt><dd>{doc.template.name} · version {doc.version.version}</dd></div>
              <div className="flex justify-between gap-3"><dt className="dim">Made</dt><dd>{fmtDate(doc.createdAt)}{maker ? ` by ${maker.name}` : ""}</dd></div>
              <div className="flex justify-between gap-3"><dt className="dim">Size</dt><dd>{Math.max(1, Math.round(doc.size / 1024))} KB</dd></div>
            </dl>
            <details className="mt-3 text-sm"><summary className="cursor-pointer font-semibold">Values used</summary>
              <dl className="mt-2 grid gap-1">{values.map(([k, v]) => <div key={k} className="flex justify-between gap-3"><dt className="dim">{fieldDef(k).label}</dt><dd className="max-w-[60%] break-words text-right">{v}</dd></div>)}</dl>
            </details>
          </Card>

          <Card>
            <h2 className="h-section">Share by link</h2>
            <p className="dim mb-3 mt-1 text-sm">A link opens the PDF without signing in, until it expires or you withdraw it. Each open is counted.</p>
            {canShare && <DocLinkForm action={createLinkAction.bind(null, doc.id)} />}
            {doc.links.length > 0 && (
              <ul className="mt-4 grid gap-2 text-sm">
                {doc.links.map((l) => {
                  const s = linkState(l, now);
                  return (
                    <li key={l.id} className="glass-flat flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                      <div>
                        <Badge tone={s === "active" ? "blue" : "dim"}>{s === "active" ? "Live" : s === "expired" ? "Expired" : "Withdrawn"}</Badge>{" "}
                        <span className="faint text-xs">{s === "active" ? "until" : "was until"} {fmtDate(l.expiresAt)}</span>
                        <div className="faint text-xs">{l.viewCount} open{l.viewCount === 1 ? "" : "s"}{l.lastViewedAt ? `, last ${fmtDate(l.lastViewedAt)}` : ""}</div>
                      </div>
                      {canShare && s === "active" && <form action={revokeLinkAction.bind(null, l.id)}><button className="btn btn-sm" type="submit">Withdraw</button></form>}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
