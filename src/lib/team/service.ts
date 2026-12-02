// Invitation and team rules that touch the database. Used by the Team page actions, the invite page,
// and the first-admin script, so every route into the consultancy follows the same rules.
import bcrypt from "bcryptjs";
import type { Plan, PrismaClient, Role } from "@prisma/client";
import { checkPassword } from "@/lib/auth/password";
import { hashToken, inviteExpiry, inviteState, isStaffRole, newToken, seatMessage, staffSeatCheck } from "./invites";

type Db = PrismaClient;

export type Result<T> = ({ ok: true } & T) | { ok: false; error: string };

export const normalizeEmail = (e: string): string => e.trim().toLowerCase();

/** Seats in use: active staff, plus open staff invitations (optionally ignoring one email that is being replaced). */
export async function staffSeatsUsed(db: Db, consultancyId: string, now = new Date(), ignoreEmail?: string): Promise<number> {
  const [users, invites] = await Promise.all([
    db.user.count({ where: { consultancyId, active: true, role: { in: ["ADMIN", "CONSULTANT"] } } }),
    db.invite.count({
      where: { consultancyId, role: { in: ["ADMIN", "CONSULTANT"] }, acceptedAt: null, revokedAt: null, expiresAt: { gt: now }, ...(ignoreEmail ? { email: { not: ignoreEmail } } : {}) },
    }),
  ]);
  return users + invites;
}

export interface NewInvite { consultancyId: string; plan: Plan; invitedById: string | null; email: string; name: string; role: Role; clientId?: string | null }

/**
 * Creates an invitation and returns the one-time token (the caller turns it into a link). Any earlier open
 * invitation for the same email in this consultancy is replaced, so only the newest link works.
 */
export async function issueInvite(db: Db, i: NewInvite, now = new Date()): Promise<Result<{ token: string; inviteId: string }>> {
  const email = normalizeEmail(i.email);
  const name = i.name.trim();
  if (name.length < 2) return { ok: false, error: "Enter the person's name" };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: "Enter a valid email" };

  if (i.role === "CLIENT_USER") {
    if (!i.clientId) return { ok: false, error: "Pick the client company this login is for" };
    const client = await db.client.findFirst({ where: { id: i.clientId, consultancyId: i.consultancyId }, select: { id: true } });
    if (!client) return { ok: false, error: "That client was not found" };
  } else if (i.clientId) {
    return { ok: false, error: "Only client logins belong to a client company" };
  }

  if (await db.user.findUnique({ where: { email }, select: { id: true } })) return { ok: false, error: "That email already has an account" };

  if (isStaffRole(i.role)) {
    const check = staffSeatCheck(i.plan, await staffSeatsUsed(db, i.consultancyId, now, email));
    if (!check.ok) return { ok: false, error: seatMessage(check.limit!) };
  }

  const token = newToken();
  const invite = await db.$transaction(async (tx) => {
    await tx.invite.updateMany({ where: { consultancyId: i.consultancyId, email, acceptedAt: null, revokedAt: null }, data: { revokedAt: now } });
    return tx.invite.create({
      data: { consultancyId: i.consultancyId, clientId: i.role === "CLIENT_USER" ? i.clientId! : null, invitedById: i.invitedById, email, name, role: i.role, tokenHash: hashToken(token), expiresAt: inviteExpiry(now) },
    });
  });
  return { ok: true, token, inviteId: invite.id };
}

export type InviteLookup =
  | { ok: true; invite: { id: string; email: string; name: string; role: Role; consultancyName: string; clientName: string | null } }
  | { ok: false; reason: "invalid" | "expired" | "accepted" | "revoked" };

/** For the invitation page. Says why a link does not work, without revealing anything else. */
export async function lookupInvite(db: Db, token: string, now = new Date()): Promise<InviteLookup> {
  if (!token || token.length > 200) return { ok: false, reason: "invalid" };
  const inv = await db.invite.findUnique({ where: { tokenHash: hashToken(token) }, include: { consultancy: { select: { name: true } }, client: { select: { name: true } } } });
  if (!inv) return { ok: false, reason: "invalid" };
  const state = inviteState(inv, now);
  if (state !== "pending") return { ok: false, reason: state };
  return { ok: true, invite: { id: inv.id, email: inv.email, name: inv.name, role: inv.role, consultancyName: inv.consultancy.name, clientName: inv.client?.name ?? null } };
}

/**
 * Turns an invitation into a login. The invitation is claimed first with a conditional update, so two people
 * opening the same link at once cannot both get an account.
 */
export async function acceptInvite(db: Db, token: string, input: { name: string; password: string }, now = new Date()): Promise<Result<{ userId: string; role: Role }>> {
  const name = input.name.trim();
  if (name.length < 2) return { ok: false, error: "Enter your name" };
  if (!token || token.length > 200) return { ok: false, error: "This invitation link is not valid" };

  const inv = await db.invite.findUnique({ where: { tokenHash: hashToken(token) }, include: { consultancy: { select: { plan: true } } } });
  if (!inv || inviteState(inv, now) !== "pending") return { ok: false, error: "This invitation link is no longer valid" };
  const weak = checkPassword(input.password, inv.email);
  if (weak) return { ok: false, error: weak };
  if (await db.user.findUnique({ where: { email: inv.email }, select: { id: true } })) return { ok: false, error: "That email already has an account" };

  if (isStaffRole(inv.role)) {
    // This invitation holds a seat itself, so only the people already signed up count against the limit here.
    const active = await db.user.count({ where: { consultancyId: inv.consultancyId, active: true, role: { in: ["ADMIN", "CONSULTANT"] } } });
    const check = staffSeatCheck(inv.consultancy.plan, active);
    if (!check.ok) return { ok: false, error: seatMessage(check.limit!) };
  }

  const passwordHash = await bcrypt.hash(input.password, 11);
  try {
    const user = await db.$transaction(async (tx) => {
      const claimed = await tx.invite.updateMany({ where: { id: inv.id, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } }, data: { acceptedAt: now } });
      if (claimed.count !== 1) throw new Error("claimed");
      return tx.user.create({
        data: { consultancyId: inv.consultancyId, clientId: inv.clientId, email: inv.email, name, passwordHash, role: inv.role, lastLoginAt: now },
      });
    });
    return { ok: true, userId: user.id, role: user.role };
  } catch (e) {
    if (e instanceof Error && e.message === "claimed") return { ok: false, error: "This invitation link is no longer valid" };
    if ((e as { code?: string }).code === "P2002") return { ok: false, error: "That email already has an account" };
    throw e;
  }
}

/** Reactivating staff must not push the consultancy over its plan. Deactivating is always allowed (not self: checked by the caller). */
export async function canReactivate(db: Db, consultancyId: string, plan: Plan, role: Role): Promise<Result<object>> {
  if (!isStaffRole(role)) return { ok: true };
  const check = staffSeatCheck(plan, await staffSeatsUsed(db, consultancyId));
  return check.ok ? { ok: true } : { ok: false, error: seatMessage(check.limit!) };
}
