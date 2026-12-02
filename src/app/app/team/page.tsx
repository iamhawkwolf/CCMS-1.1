import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { requireCan } from "@/lib/auth/context";
import { PLAN_LIMITS } from "@/lib/features/registry";
import { PERMISSION_TABLE } from "@/lib/auth/permissions";
import { inviteState } from "@/lib/team/invites";
import { staffSeatsUsed } from "@/lib/team/service";
import { InviteForm, ReissueButton } from "@/components/invite-form";
import { Badge, Card, Empty, PageHeader, fmtDate } from "@/components/ui";
import { assignClient, createInvite, reissueInvite, revokeInvite, setUserActive, unassignClient } from "./actions";

export const metadata: Metadata = { title: "Team" };

const ROLE_LABEL = { ADMIN: "Admin", CONSULTANT: "Consultant", CLIENT_USER: "Client user" } as const;

function Access({ v }: { v: string }) {
  if (v === "yes") return <Badge tone="green">Yes</Badge>;
  if (v === "no") return <span className="faint">No</span>;
  return <span>{v}</span>;
}

export default async function TeamPage() {
  const ctx = await requireCan("team.manage");
  const now = new Date();
  const [users, invites, clients, seatsUsed] = await Promise.all([
    db.user.findMany({
      where: { consultancyId: ctx.consultancyId },
      orderBy: [{ role: "asc" }, { createdAt: "asc" }],
      include: { client: { select: { id: true, name: true } }, assignments: { select: { clientId: true } } },
    }),
    db.invite.findMany({ where: { consultancyId: ctx.consultancyId, acceptedAt: null, revokedAt: null }, orderBy: { createdAt: "desc" }, include: { client: { select: { name: true } } } }),
    db.client.findMany({ where: { consultancyId: ctx.consultancyId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    staffSeatsUsed(db, ctx.consultancyId, now),
  ]);

  const staff = users.filter((u) => u.role !== "CLIENT_USER");
  const clientUsers = users.filter((u) => u.role === "CLIENT_USER");
  const clientName = new Map(clients.map((c) => [c.id, c.name]));
  const limit = PLAN_LIMITS[ctx.plan].maxTeamMembers;

  return (
    <>
      <PageHeader eyebrow="Team" title="People and access">
        <Badge tone={limit !== null && seatsUsed >= limit ? "red" : "dim"}>Team seats {seatsUsed} / {limit ?? "unlimited"}</Badge>
      </PageHeader>

      <div className="grid gap-5 xl:grid-cols-[3fr_2fr]">
        <div className="grid content-start gap-5">
          <Card>
            <h2 className="h-section">Invite someone</h2>
            <p className="dim mb-4 mt-1 text-sm">They get a one-time link, choose their own password, and land in the right place for their role. Client users see only their own company in the portal.</p>
            <InviteForm action={createInvite} clients={clients} />
          </Card>

          <Card>
            <h2 className="h-section mb-3">Pending invitations</h2>
            {invites.length === 0 ? <p className="dim text-sm">No open invitations.</p> : (
              <ul className="grid gap-2">
                {invites.map((i) => {
                  const expired = inviteState(i, now) === "expired";
                  return (
                    <li key={i.id} className="glass-flat grid gap-2 px-4 py-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-semibold">{i.name}</span> <span className="faint">· {i.email}</span>
                          <div className="faint text-xs">{ROLE_LABEL[i.role]}{i.client ? ` at ${i.client.name}` : ""} · {expired ? "expired" : "expires"} {fmtDate(i.expiresAt)}</div>
                        </div>
                        <div className="flex items-center gap-2">
                          {expired ? <Badge tone="red">Expired</Badge> : <Badge tone="blue">Pending</Badge>}
                          <form action={revokeInvite.bind(null, i.id)}><button className="btn btn-sm" type="submit">Revoke</button></form>
                        </div>
                      </div>
                      <ReissueButton action={reissueInvite.bind(null, i.id)} />
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card>
            <h2 className="h-section mb-3">Staff</h2>
            <ul className="grid gap-3">
              {staff.map((u) => {
                const mine = new Set(u.assignments.map((a) => a.clientId));
                const free = clients.filter((c) => !mine.has(c.id));
                const self = u.id === ctx.userId;
                return (
                  <li key={u.id} className="glass-flat grid gap-2 px-4 py-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-semibold">{u.name}</span>{self && <span className="faint"> (you)</span>} <span className="faint">· {u.email}</span>
                        <div className="faint text-xs">Last sign-in {u.lastLoginAt ? fmtDate(u.lastLoginAt) : "never"}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge tone={u.role === "ADMIN" ? "blue" : "dim"}>{ROLE_LABEL[u.role]}</Badge>
                        {!u.active && <Badge tone="red">Deactivated</Badge>}
                        {!self && (
                          <form action={setUserActive.bind(null, u.id, !u.active)}><button className="btn btn-sm" type="submit">{u.active ? "Deactivate" : "Reactivate"}</button></form>
                        )}
                      </div>
                    </div>
                    {u.role === "ADMIN" ? (
                      <div className="faint text-xs">Sees every client.</div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        {mine.size === 0 && <span className="faint text-xs">No clients assigned.</span>}
                        {[...mine].map((cid) => (
                          <form key={cid} action={unassignClient.bind(null, u.id, cid)}>
                            <button className="badge b-dim" type="submit" aria-label={`Remove ${clientName.get(cid) ?? "client"} from ${u.name}`} title="Remove">{clientName.get(cid) ?? "Client"} ✕</button>
                          </form>
                        ))}
                        {free.length > 0 && (
                          <form action={assignClient.bind(null, u.id)} className="flex gap-2">
                            <select className="input" name="clientId" aria-label={`Assign a client to ${u.name}`}>{free.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                            <button className="btn btn-sm" type="submit">Assign</button>
                          </form>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </Card>

          <Card>
            <h2 className="h-section mb-3">Client users</h2>
            {clientUsers.length === 0 ? <Empty title="No client logins yet" hint="Invite one above and pick the company. They will see only that company in the portal." /> : (
              <ul className="grid gap-2">
                {clientUsers.map((u) => (
                  <li key={u.id} className="glass-flat flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                    <div>
                      <span className="font-semibold">{u.name}</span> <span className="faint">· {u.email}</span>
                      <div className="faint text-xs">{u.client ? <Link href={`/app/clients/${u.client.id}`} className="accent">{u.client.name}</Link> : "No company"} · last sign-in {u.lastLoginAt ? fmtDate(u.lastLoginAt) : "never"}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      {!u.active && <Badge tone="red">Deactivated</Badge>}
                      <form action={setUserActive.bind(null, u.id, !u.active)}><button className="btn btn-sm" type="submit">{u.active ? "Deactivate" : "Reactivate"}</button></form>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="grid content-start gap-5">
          <Card>
            <h2 className="h-section mb-3">Who can do what</h2>
            <table className="table">
              <thead><tr><th>Action</th><th>Admin</th><th>Consultant</th><th>Client</th></tr></thead>
              <tbody>
                {PERMISSION_TABLE.map((r) => (
                  <tr key={r.what}><td>{r.what}</td><td><Access v={r.admin} /></td><td><Access v={r.consultant} /></td><td><Access v={r.client} /></td></tr>
                ))}
              </tbody>
            </table>
            <p className="faint mt-3 text-xs">Deactivating someone ends their access at once and keeps everything they did. Clients you assign to a consultant are the only ones that consultant can open.</p>
          </Card>
        </div>
      </div>
    </>
  );
}
