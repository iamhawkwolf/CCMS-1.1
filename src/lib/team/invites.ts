// Pure helpers for invitations: token, expiry, state. No database here, so they are easy to test.
import { createHash, randomBytes } from "node:crypto";
import { PLAN_LIMITS, type PlanName } from "@/lib/features/registry";

export const INVITE_TTL_DAYS = 7;

/** 256 random bits, URL-safe. This is the secret in the invitation link. */
export const newToken = (): string => randomBytes(32).toString("base64url");

/** Only this hash is stored. */
export const hashToken = (token: string): string => createHash("sha256").update(token).digest("hex");

export const inviteExpiry = (now = new Date()): Date => new Date(now.getTime() + INVITE_TTL_DAYS * 24 * 60 * 60_000);

export type InviteState = "pending" | "expired" | "accepted" | "revoked";

export function inviteState(i: { acceptedAt: Date | null; revokedAt: Date | null; expiresAt: Date }, now = new Date()): InviteState {
  if (i.acceptedAt) return "accepted";
  if (i.revokedAt) return "revoked";
  if (i.expiresAt.getTime() <= now.getTime()) return "expired";
  return "pending";
}

/** Staff seats are admins and consultants. Client users never count. */
export const isStaffRole = (role: string): boolean => role === "ADMIN" || role === "CONSULTANT";

export interface SeatCheck { ok: boolean; limit: number | null }

/** Can one more staff member be added when `used` seats are already taken (active staff plus open invitations)? */
export function staffSeatCheck(plan: PlanName, used: number): SeatCheck {
  const limit = PLAN_LIMITS[plan].maxTeamMembers;
  return { ok: limit === null || used < limit, limit };
}

export const seatMessage = (limit: number): string => `Your plan allows ${limit} team member${limit === 1 ? "" : "s"}. Upgrade to add more.`;

export const MIN_PASSWORD = 8;
