import type { Metadata } from "next";
import { db } from "@/lib/db";
import { clientScope, requireCan } from "@/lib/auth/context";
import { requisitionClientIds } from "@/lib/services/requisition-admin";
import { ClientOwnerPicker, type PickerOwner } from "@/components/client-owner-picker";
import { ActionForm } from "@/components/action-form";
import { Card, Empty, ErrorLine, PageHeader } from "@/components/ui";
import { createRequisition } from "../actions";
import { RequisitionFields } from "../fields";

export const metadata: Metadata = { title: "New requisition" };

export default async function NewRequisition({ searchParams }: { searchParams: Promise<{ error?: string; client?: string }> }) {
  const ctx = await requireCan("requisitions.manage");
  const { error, client } = await searchParams;
  const tracked = await requisitionClientIds(ctx);
  const [clients, assignments] = await Promise.all([
    db.client.findMany({ where: { ...clientScope(ctx), active: true, id: { in: tracked } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.clientAssignment.findMany({ where: { clientId: { in: tracked }, user: { active: true, role: { in: ["ADMIN", "CONSULTANT"] }, consultancyId: ctx.consultancyId } }, select: { clientId: true, user: { select: { id: true, name: true } } } }),
  ]);
  const ownersByClient: Record<string, PickerOwner[]> = {};
  for (const a of assignments) (ownersByClient[a.clientId] ??= []).push(a.user);
  for (const list of Object.values(ownersByClient)) list.sort((x, y) => x.name.localeCompare(y.name));

  return (
    <>
      <PageHeader eyebrow="Requisitions" title="Log a requisition" back="/app/requisitions" />
      {error && <ErrorLine>{error}</ErrorLine>}
      {clients.length === 0 ? (
        <Empty title="No client to log a requisition for" hint="Requisitions need a client you are assigned to, with the requisition tracker switched on." />
      ) : (
        <div className="max-w-3xl">
          <Card>
           <ActionForm action={createRequisition} submit="Log requisition" className="grid gap-4 sm:grid-cols-2">
            <p className="dim text-sm sm:col-span-2">Use this when a client asks over the phone, on WhatsApp or by email. Clients can also raise one themselves in the portal.</p>
            <ClientOwnerPicker clients={clients} ownersByClient={ownersByClient} defaultClientId={client} defaultOwnerId={ctx.userId} />
            <RequisitionFields />
           </ActionForm>
          </Card>
        </div>
      )}
    </>
  );
}
