// Password reset links, database side (T3.2). Same shape as invitations: a random token in the link, only its hash stored.
import bcrypt from "bcryptjs";
import type { PrismaClient } from "@prisma/client";
import { hashToken, newToken } from "@/lib/team/invites";
import { checkPassword } from "./password";
import { resetExpiry, resetState, type ResetState } from "./reset";

type Db = PrismaClient;

export interface ResetRequest { token: string; user: { id: string; name: string; email: string; consultancyId: string } }

/**
 * Makes a fresh reset link for an active, non-demo user and cancels any earlier open ones, so only the newest works.
 * Returns null when there is nothing to send (no such user, deactivated, demo). The caller must answer the visitor the
 * same way either way.
 */
export async function createReset(db: Db, emailRaw: string, now = new Date()): Promise<ResetRequest | null> {
  const email = emailRaw.trim().toLowerCase();
  const u = await db.user.findUnique({ where: { email }, select: { id: true, name: true, email: true, active: true, consultancyId: true, consultancy: { select: { isDemo: true } } } });
  if (!u || !u.active || u.consultancy.isDemo) return null;
  const token = newToken();
  await db.$transaction([
    db.passwordReset.updateMany({ where: { userId: u.id, usedAt: null }, data: { usedAt: now } }),
    db.passwordReset.create({ data: { userId: u.id, tokenHash: hashToken(token), expiresAt: resetExpiry(now) } }),
  ]);
  return { token, user: { id: u.id, name: u.name, email: u.email, consultancyId: u.consultancyId } };
}

export type ResetLookup = { ok: true; name: string } | { ok: false; reason: Exclude<ResetState, "valid"> | "invalid" };

export async function lookupReset(db: Db, token: string, now = new Date()): Promise<ResetLookup> {
  if (!token || token.length > 200) return { ok: false, reason: "invalid" };
  const r = await db.passwordReset.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: { select: { name: true, active: true } } } });
  if (!r || !r.user.active) return { ok: false, reason: "invalid" };
  const state = resetState(r, now);
  return state === "valid" ? { ok: true, name: r.user.name } : { ok: false, reason: state };
}

export type CompleteResult = { ok: true; user: { id: string; name: string; email: string; consultancyId: string } } | { ok: false; error: string };

/**
 * Sets the new password. The link is claimed first with a conditional update, so two clicks cannot both use it.
 * Bumping the session version signs the person out on every device, and any other open reset links are cancelled.
 */
export async function completeReset(db: Db, token: string, password: string, now = new Date()): Promise<CompleteResult> {
  if (!token || token.length > 200) return { ok: false, error: "This link is not valid" };
  const r = await db.passwordReset.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: { select: { id: true, name: true, email: true, active: true, consultancyId: true } } } });
  if (!r || !r.user.active || resetState(r, now) !== "valid") return { ok: false, error: "This link is no longer valid. Ask for a new one." };
  const problem = checkPassword(password, r.user.email);
  if (problem) return { ok: false, error: problem };

  const passwordHash = await bcrypt.hash(password, 11);
  try {
    await db.$transaction(async (tx) => {
      const claimed = await tx.passwordReset.updateMany({ where: { id: r.id, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now } });
      if (claimed.count !== 1) throw new Error("claimed");
      await tx.user.update({ where: { id: r.userId }, data: { passwordHash, sessionVersion: { increment: 1 } } });
      await tx.passwordReset.updateMany({ where: { userId: r.userId, usedAt: null }, data: { usedAt: now } });
    });
  } catch (e) {
    if (e instanceof Error && e.message === "claimed") return { ok: false, error: "This link is no longer valid. Ask for a new one." };
    throw e;
  }
  return { ok: true, user: { id: r.user.id, name: r.user.name, email: r.user.email, consultancyId: r.user.consultancyId } };
}

/** Deletes reset links that ended more than a month ago. */
export async function purgeOldResets(db: Db, now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - 30 * 24 * 60 * 60_000);
  const r = await db.passwordReset.deleteMany({ where: { OR: [{ expiresAt: { lt: cutoff } }, { usedAt: { lt: cutoff } }] } });
  return r.count;
}
