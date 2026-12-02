import type { Metadata } from "next";
import { requireCan } from "@/lib/auth/context";
import { KIND_LABEL } from "@/lib/docs/starters";
import { Card, Field, PageHeader } from "@/components/ui";
import { createTemplateAction } from "../actions";

export const metadata: Metadata = { title: "New template" };

export default async function NewTemplatePage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  await requireCan("templates.manage");
  const { error } = await searchParams;
  return (
    <>
      <PageHeader eyebrow="Templates" title="New template" back="/app/templates" />
      {error && <p role="alert" className="badge b-red mb-4" style={{ textTransform: "none" }}>{error}</p>}
      <form action={createTemplateAction} className="grid max-w-xl gap-4">
        <Card className="grid gap-4">
          <Field label="Name" hint="For example: Offer letter (senior roles)"><input className="input" name="name" required minLength={2} maxLength={80} /></Field>
          <Field label="Kind">
            <select className="input" name="kind" defaultValue="OFFER">{Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          </Field>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="fromStarter" defaultChecked className="mt-1" /><span>Start from the starter wording for this kind (does nothing for "Other")</span></label>
          <div><button className="btn btn-primary" type="submit">Create and edit</button></div>
        </Card>
      </form>
    </>
  );
}
