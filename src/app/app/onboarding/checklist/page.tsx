import type { Metadata } from "next";
import { db } from "@/lib/db";
import { clientScope, requireStaff } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { moduleOn } from "@/lib/hr/gate";
import { CAT_LABEL, formatChecklist } from "@/lib/hr/onboarding";
import { loadTemplate } from "@/lib/hr/onboarding-service";
import { ActionForm } from "@/components/action-form";
import { ModuleOff, PeopleTabs } from "@/components/people-tabs";
import { Card, Empty, PageHeader } from "@/components/ui";
import { saveTemplateAction } from "../actions";

export const metadata: Metadata = { title: "Onboarding checklists" };

export default async function ChecklistTemplates({ searchParams }: { searchParams: Promise<{ client?: string }> }) {
  const ctx = await requireStaff();
  if (!(await moduleOn(ctx, "onboarding"))) return <ModuleOff name="Onboarding" />;
  const sp = await searchParams;
  const clients = await db.client.findMany({ where: { ...clientScope(ctx), active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const chosen = clients.find((c) => c.id === sp.client) ?? clients[0];
  const tpl = chosen ? await loadTemplate(db, chosen.id) : null;
  const canManage = can(ctx.role, "employees.manage");
  return (
    <>
      <PageHeader eyebrow="Onboarding" title="Checklists by client" back="/app/onboarding" />
      <PeopleTabs ctx={ctx} active="onboarding" />
      {!chosen || !tpl ? <Empty title="No clients yet" hint="Add a client first." /> : (
        <Card>
          <form className="mb-4 flex flex-wrap items-center gap-2" action="/app/onboarding/checklist">
            <select className="input" style={{ maxWidth: "16rem" }} name="client" defaultValue={chosen.id} aria-label="Client">{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
            <button className="btn btn-sm" type="submit">Show</button>
          </form>
          <p className="dim mb-3 text-sm">{tpl.custom ? `${chosen.name} has its own checklist.` : `${chosen.name} uses the standard checklist. Change it below to make one for this client.`} One task per line: <span className="font-mono">category | task | who does it | days from joining</span>. Use a minus for days before joining. Categories: {Object.values(CAT_LABEL).join(", ")}. Lines starting with # are ignored.</p>
          {canManage ? (
            <ActionForm action={saveTemplateAction.bind(null, chosen.id)} submit="Save checklist" key={chosen.id}>
              <textarea className="input font-mono" name="items" rows={14} defaultValue={formatChecklist(tpl.items)} aria-label="Checklist" />
              <p className="faint text-xs">Clear the box and save to go back to the standard list. People already onboarding keep the list they started with.</p>
            </ActionForm>
          ) : <pre className="glass-flat p-3 text-sm whitespace-pre-wrap">{formatChecklist(tpl.items)}</pre>}
        </Card>
      )}
    </>
  );
}
