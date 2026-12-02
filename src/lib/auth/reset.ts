// Pure rules for password reset links (T3.2). The database side lives in reset-service.ts.
export const RESET_TTL_MINUTES = 60;

export const resetExpiry = (now = new Date()): Date => new Date(now.getTime() + RESET_TTL_MINUTES * 60_000);

export type ResetState = "valid" | "expired" | "used";

export function resetState(r: { usedAt: Date | null; expiresAt: Date }, now = new Date()): ResetState {
  if (r.usedAt) return "used";
  return r.expiresAt.getTime() <= now.getTime() ? "expired" : "valid";
}

export const RESET_WHY: Record<Exclude<ResetState, "valid"> | "invalid", [string, string]> = {
  invalid: ["This link is not valid", "Check that you copied the whole link, or ask for a new one."],
  expired: ["This link has expired", `Reset links last ${RESET_TTL_MINUTES} minutes. Ask for a new one.`],
  used: ["This link was already used", "Ask for a new one if you still need to reset your password."],
};
