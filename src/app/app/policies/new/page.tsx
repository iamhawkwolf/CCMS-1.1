import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getClientFor, requireCan } from "@/lib/auth/context";
import { moduleOn } from "@/lib/hr/gate";
import { isoDate } from "@/lib/hr/dates";
import { reviewState } from "@/lib/hr/policy";
import { defaultValues } from "@/lib/hr/policy";
import { templateByKey } from "@/lib/hr/policy-templates";
import { istToday } from "@/lib/time";
import { ActionForm } from "@/components/action-form";
import { ModuleOff } from "@/components/people-tabs";
import { PolicyDetailFields } from "@/components/policy-fields";
import { Badge, Card, Field, Notice, PageHeader } from "@/components/ui";
import { createPolicyAction } from "../actions";

export const metadata: Metadata = { title: "Make a policy" };

export default async function NewPolicy({ searchParams }: { searchParams: Promise<{ client?: string; template?: string }> }) {
  const ctx = await requireCan("employees.manage");
  if (!(await moduleOn(ctx, "policies"))) return <ModuleOff name="Policies and handbook" />;
  const sp = await searchParams;
  const t = templateByKey(sp.template ?? "");
  const client = sp.client ? await getClientFor(ctx, sp.client) : null;
  if (!t || !client) notFound();
  const today = istToday(new Date());
  const rv = reviewState(t.reviewedOn, today);

  return (
    <>
      <PageHeader eyebrow={`${client.name} · New policy`} title={t.name} back="/app/policies"><Badge tone={rv.tone}>{rv.label}</Badge></PageHeader>
      <Notice tone="red">Starter wording is not legal advice. Have a lawyer check it before it is used with {client.name}'s employees. The PDF carries a "not checked by a lawyer" line until you record the date it was checked.</Notice>
      <Card className="mt-5">
        <ActionForm action={createPolicyAction} submit="Make the policy and its PDF" className="grid gap-4">
          <input type="hidden" name="clientId" value={client.id} />
          <input type="hidden" name="templateKey" value={t.key} />
          <PolicyDetailFields fields={t.fields} values={defaultValues(t)} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Takes effect on"><input className="input" type="date" name="effectiveFrom" required defaultValue={isoDate(today)} /></Field>
            <Field label="Checked by a lawyer on" hint="Leave empty if it has not been"><input className="input" type="date" name="reviewedOn" /></Field>
          </div>
        </ActionForm>
      </Card>
    </>
  );
}
