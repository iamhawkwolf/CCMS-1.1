import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { clientScope, requireStaff } from "@/lib/auth/context";
import { STATES } from "@/lib/compliance/rules";
import { PLAN_LIMITS } from "@/lib/features/registry";
import { Badge, ButtonLink, Card, Empty, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Clients" };

export default async function ClientsPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string; show?: string }> }) {
  const ctx = await requireStaff();
  const { error, notice, show } = await searchParams;
  const archived = show === "archived";
  const [clients, archivedCount] = await Promise.all([
    db.client.findMany({ where: { ...clientScope(ctx), active: !archived }, orderBy: { name: "asc" }, include: { _count: { select: { employees: true, requisitions: true } } } }),
    db.client.count({ where: { ...clientScope(ctx), active: false } }),
  ]);
  const limit = PLAN_LIMITS[ctx.plan].maxClients;

  return (
    <>
      <PageHeader eyebrow="Clients" title="Client companies">
        {ctx.role === "ADMIN" && <ButtonLink href="/app/clients/new" primary>Add client</ButtonLink>}
      </PageHeader>
      {notice && <p role="status" className="badge b-green mb-4" style={{ textTransform: "none" }}>{notice}</p>}
      {error && <p role="alert" className="badge b-red mb-4" style={{ textTransform: "none" }}>{error}</p>}
      <p className="faint mb-4 text-sm">
        {!archived && limit !== null && <>{clients.length} of {limit} clients on your plan. </>}
        {archived ? <Link href="/app/clients" className="underline">Back to current clients</Link> : archivedCount > 0 && <Link href="/app/clients?show=archived" className="underline">Archived ({archivedCount})</Link>}
      </p>
      {clients.length === 0 ? (
        <Empty title={archived ? "No archived clients" : "No clients yet"} hint={archived ? "Clients you archive are kept here and do not use a place on your plan." : ctx.role === "ADMIN" ? "Add your first client company." : "Ask your admin to assign clients to you."} action={ctx.role === "ADMIN" ? <ButtonLink href="/app/clients/new" primary>Add client</ButtonLink> : undefined} />
      ) : (
        <Card className="overflow-x-auto !p-2">
          <table className="table">
            <thead><tr><th>Company</th><th>State</th><th>Registrations</th><th>Employees</th><th>Requisitions</th></tr></thead>
            <tbody>
              {clients.map((c) => (
                <tr key={c.id}>
                  <td><Link href={`/app/clients/${c.id}`} className="font-semibold hover:underline">{c.name}</Link></td>
                  <td>{STATES[c.state] ?? c.state}</td>
                  <td className="flex flex-wrap gap-1">
                    {c.pfNumber && <Badge tone="dim">PF</Badge>}
                    {c.esiNumber && <Badge tone="dim">ESI</Badge>}
                    {c.ptNumber && <Badge tone="dim">PT</Badge>}
                    {c.tan && <Badge tone="dim">TDS</Badge>}
                    {c.lwfNumber && <Badge tone="dim">LWF</Badge>}
                  </td>
                  <td>{c._count.employees}</td>
                  <td>{c._count.requisitions}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </>
  );
}
