// Attempt limits (T3.3). Pure rules: the database wrapper in limits.ts stores the state and calls these.
// A "hit" is one failed sign-in, one reset request, or one wrong current-password try. Too many hits inside the
// window locks the key for a while. Keys are built from what the visitor typed (lower-case email), whether or not
// that account exists, so the lock never reveals which emails have accounts.
export interface Policy { max: number; windowMs: number; lockMs: number }
export interface LimitState { count: number; windowStart: Date; lockedUntil: Date | null }

const MIN = 60_000;

export const POLICIES = {
  /** Wrong passwords for one email. */
  loginEmail: { max: 10, windowMs: 15 * MIN, lockMs: 15 * MIN },
  /** Wrong passwords from one address, across any emails (stops one machine trying many accounts). */
  loginIp: { max: 30, windowMs: 15 * MIN, lockMs: 15 * MIN },
  /** "Forgot password" requests for one email. */
  resetEmail: { max: 3, windowMs: 60 * MIN, lockMs: 60 * MIN },
  resetIp: { max: 10, windowMs: 60 * MIN, lockMs: 60 * MIN },
  /** Wrong current password while signed in. */
  passwordChange: { max: 5, windowMs: 15 * MIN, lockMs: 15 * MIN },
  /** Uploads and unknown-link tries on public links (new-joiner upload page), per address. */
  publicLink: { max: 80, windowMs: 60 * MIN, lockMs: 30 * MIN },
  /** Resume uploads and applications through a public job link T40, per visitor address. */
  jobApply: { max: 20, windowMs: 60 * MIN, lockMs: 60 * MIN },
} as const satisfies Record<string, Policy>;

export type PolicyName = keyof typeof POLICIES;

/** Milliseconds left on a lock, or 0 when the key is free to try. */
export function lockedForMs(state: LimitState | null | undefined, now: Date): number {
  if (!state?.lockedUntil) return 0;
  return Math.max(0, state.lockedUntil.getTime() - now.getTime());
}

/** The state after one more hit. A finished lock or an old window starts again from one. */
export function registerHit(state: LimitState | null | undefined, now: Date, p: Policy): LimitState {
  const lockOver = !!state?.lockedUntil && state.lockedUntil.getTime() <= now.getTime();
  const windowOver = !state || now.getTime() - state.windowStart.getTime() >= p.windowMs;
  if (!state || lockOver || (windowOver && !state.lockedUntil)) return lockIfNeeded({ count: 1, windowStart: now, lockedUntil: null }, now, p);
  return lockIfNeeded({ count: state.count + 1, windowStart: state.windowStart, lockedUntil: state.lockedUntil }, now, p);
}

function lockIfNeeded(s: LimitState, now: Date, p: Policy): LimitState {
  return s.count >= p.max && !s.lockedUntil ? { ...s, lockedUntil: new Date(now.getTime() + p.lockMs) } : s;
}

/** "about 15 minutes", "1 minute", "a few seconds": for the message shown to the person who is locked out. */
export function waitLabel(ms: number): string {
  if (ms <= 60_000) return ms <= 0 ? "a moment" : ms < 45_000 ? "a few seconds" : "1 minute";
  const m = Math.ceil(ms / 60_000);
  return m >= 90 ? `about ${Math.round(m / 60)} hours` : `${m} minutes`;
}

export const lockMessage = (ms: number): string => `Too many attempts. Try again in ${waitLabel(ms)}.`;

/** The visitor's address from the proxy header, or null when we cannot tell (then no address limit applies rather than one shared bucket). */
export function ipFromForwarded(forwardedFor: string | null | undefined): string | null {
  const first = forwardedFor?.split(",")[0]?.trim();
  return first && /^[0-9a-fA-F:.]{3,45}$/.test(first) ? first : null;
}
