import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { clientScope, requireCan } from "@/lib/auth/context";
import { inputFields } from "@/lib/docs/service";
import { isAuto } from "@/lib/docs/fields";
import { usedFields } from "@/lib/docs/template";
import { DocumentForm } from "@/components/document-form";
import { Card, Empty, Field, PageHeader } from "@/components/ui";
import { createDocumentAction } from "../actions";

export const metadata: Metadata = { title: "Make a letter" };

export default async function NewDocumentPage({ searchParams }: { searchParams: Promise<{ template?: string; client?: string }> }) {
  const ctx = await requireCan("documents.create");
  const { template: tid, client: cid } = await searchParams;
  const [templates, clients] = await Promise.all([
    db.docTemplate.findMany({ where: { consultancyId: ctx.consultancyId, archivedAt: null }, orderBy: [{ kind: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
    db.client.findMany({ where: { ...clientScope(ctx), active: true }, orderBy: { name: "asc" }, select: { id: true, name: true, address: true } }),
  ]);
  const template = templates.find((t) => t.id === tid);
  const client = clients.find((c) => c.id === cid);

  if (templates.length === 0) {
    return (
      <>
        <PageHeader eyebrow="Documents" title="Make a letter" back="/app/documents" />
        <Empty title="No templates yet" hint="Add the starter set first, then come back here." action={<Link href="/app/templates" className="btn btn-primary">Go to templates</Link>} />
      </>
    );
  }

  let form: React.ReactNode = null;
  if (template && client) {
    const t = await db.docTemplate.findFirstOrThrow({ where: { id: template.id }, include: { versions: { orderBy: { version: "desc" }, take: 1 } } });
    const v = t.versions[0]!;
    const fields = inputFields(v.title, v.body);
    const auto = usedFields(v.title, v.body).filter((u) => isAuto(u.path));
    form = (
      <Card>
        <h2 className="h-section">Details for {template.name}</h2>
        <p className="dim mb-4 mt-1 text-sm">For {client.name}. Version {v.version} of the template will be used and kept with the letter.</p>
        <DocumentForm
          action={createDocumentAction.bind(null, template.id, client.id)}
          fields={fields}
          autoNote={auto.length ? "Your letterhead, your name as signer, the client's details and today's date are filled in for you." : "Your letterhead and signature are added for you."}
        />
      </Card>
    );
  }

  return (
    <>
      <PageHeader eyebrow="Documents" title="Make a letter" back="/app/documents" />
      <div className="grid max-w-3xl gap-5">
        <Card>
          <form className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end" method="get">
            <Field label="Template">
              <select className="input" name="template" defaultValue={template?.id ?? ""} required>
                <option value="" disabled>Choose a template</option>
                {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </Field>
            <Field label="Client">
              <select className="input" name="client" defaultValue={client?.id ?? ""} required>
                <option value="" disabled>Choose a client</option>
                {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
            <button className="btn" type="submit">{template && client ? "Change" : "Continue"}</button>
          </form>
          {clients.length === 0 && <p className="dim mt-3 text-sm">You have no clients you can make letters for yet.</p>}
        </Card>
        {form}
      </div>
    </>
  );
}
