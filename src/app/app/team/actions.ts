"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Role } from "@prisma/client";
import { db } from "@/lib/db";
import { requireCan } from "@/lib/auth/context";
import { audit } from "@/lib/audit";
import { canReactivate, issueInvite } from "@/lib/team/service";
import { baseUrl, inviteLink } from "@/lib/team/url";

/** What the invitation forms get back. The link is shown once, right after it is made; it cannot be read again. */
export type InviteFormState = { error?: string; link?: string; email?: string } | undefined;

const roleSchema = z.enum(["ADMIN", "CONSULTANT", "CLIENT_USER"]);

export async function createInvite(_: InviteFormState, form: FormData): Promise<InviteFormState> {
  const ctx = await requireCan("team.manage");
  const role = roleSchema.safeParse(form.get("role"));
  if (!role.success) return { error: "Pick a role" };
  const clientId = role.data === "CLIENT_USER" ? String(form.get("clientId") ?? "") || null : null;

  const res = await issueInvite(db, {
    consultancyId: ctx.consultancyId,
    plan: ctx.plan,
    invitedById: ctx.userId,
    email: String(form.get("email") ?? ""),
    name: String(form.get("name") ?? ""),
    role: role.data,
    clientId,
  });
  if (!res.ok) return { error: res.error };

  await audit(ctx.consultancyId, ctx.userId, "team.invite", "Invite", res.inviteId, { role: role.data, clientId });
  revalidatePath("/app/team");
  if (clientId) revalidatePath(`/app/clients/${clientId}`);
  return { link: inviteLink(await baseUrl(), res.token), email: String(form.get("email") ?? "").trim().toLowerCase() };
}

/** Replaces an open invitation with a fresh link (the old link stops working). */
export async function reissueInvite(inviteId: string): Promise<InviteFormState> {
  const ctx = await requireCan("team.manage");
  const old = await db.invite.findFirst({ where: { id: inviteId, consultancyId: ctx.consultancyId, acceptedAt: null } });
  if (!old) return { error: "That invitation was not found" };
  const res = await issueInvite(db, { consultancyId: ctx.consultancyId, plan: ctx.plan, invitedById: ctx.userId, email: old.email, name: old.name, role: old.role, clientId: old.clientId });
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "team.invite_reissue", "Invite", res.inviteId);
  revalidatePath("/app/team");
  return { link: inviteLink(await baseUrl(), res.token), email: old.email };
}

export async function revokeInvite(inviteId: string): Promise<void> {
  const ctx = await requireCan("team.manage");
  const r = await db.invite.updateMany({ where: { id: inviteId, consultancyId: ctx.consultancyId, acceptedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
  if (r.count === 1) await audit(ctx.consultancyId, ctx.userId, "team.invite_revoke", "Invite", inviteId);
  revalidatePath("/app/team");
}

/** Deactivating ends the person's access at their next request; nothing they created is deleted. */
export async function setUserActive(userId: string, active: boolean): Promise<void> {
  const ctx = await requireCan("team.manage");
  if (userId === ctx.userId) return; // an admin cannot lock themselves out, so there is always one active admin
  const user = await db.user.findFirst({ where: { id: userId, consultancyId: ctx.consultancyId } });
  if (!user || user.active === active) return;
  if (active) {
    const ok = await canReactivate(db, ctx.consultancyId, ctx.plan, user.role as Role);
    if (!ok.ok) return;
  }
  await db.user.update({ where: { id: userId }, data: { active } });
  await audit(ctx.consultancyId, ctx.userId, active ? "team.reactivate" : "team.deactivate", "User", userId);
  revalidatePath("/app/team");
}

export async function assignClient(userId: string, form: FormData): Promise<void> {
  const ctx = await requireCan("clients.assign");
  const clientId = String(form.get("clientId") ?? "");
  const [user, client] = await Promise.all([
    db.user.findFirst({ where: { id: userId, consultancyId: ctx.consultancyId, role: "CONSULTANT" } }),
    db.client.findFirst({ where: { id: clientId, consultancyId: ctx.consultancyId } }),
  ]);
  if (!user || !client) return;
  await db.clientAssignment.upsert({ where: { userId_clientId: { userId, clientId } }, create: { userId, clientId }, update: {} });
  await audit(ctx.consultancyId, ctx.userId, "client.assign", "Client", clientId, { userId });
  revalidatePath("/app/team");
  revalidatePath(`/app/clients/${clientId}`);
}

export async function unassignClient(userId: string, clientId: string): Promise<void> {
  const ctx = await requireCan("clients.assign");
  const client = await db.client.findFirst({ where: { id: clientId, consultancyId: ctx.consultancyId }, select: { id: true } });
  if (!client) return;
  const r = await db.clientAssignment.deleteMany({ where: { userId, clientId, user: { consultancyId: ctx.consultancyId } } });
  if (r.count > 0) await audit(ctx.consultancyId, ctx.userId, "client.unassign", "Client", clientId, { userId });
  revalidatePath("/app/team");
  revalidatePath(`/app/clients/${clientId}`);
}
