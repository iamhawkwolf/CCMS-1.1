// Licences and registrations that expire (T20.7), and the gratuity reminder (T20.3). Pure helpers.
import { addMonthsUtc, daysBetween } from "@/lib/hr/dates";
import type { GeneratedTask } from "./generate";

export const REGISTRATION_LABEL = {
  SHOPS_EST: "Shops and Establishment registration",
  CLRA_LICENCE: "Contract labour licence",
  FACTORY: "Factory licence",
  TRADE: "Trade licence",
  OTHER: "Licence or registration",
} as const;
export type RegistrationKind = keyof typeof REGISTRATION_LABEL;
export const REGISTRATION_KINDS = Object.keys(REGISTRATION_LABEL) as RegistrationKind[];
export const isRegistrationKind = (v: string): v is RegistrationKind => Object.prototype.hasOwnProperty.call(REGISTRATION_LABEL, v);

/** The renewal task is due this many days before the licence runs out, so there is time to apply. */
export const RENEWAL_LEAD_DAYS = 30;
/** A licence that lapsed more than this long ago no longer produces a task. */
export const LAPSED_FORGET_DAYS = 90;

const iso = (d: Date): string => d.toISOString().slice(0, 10);
const day = (d: Date): string => d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });

export interface RegistrationLike { id: string; kind: string; number: string | null; expiresOn: Date }

/** Renewal tasks for licences that expire inside the window (or already have). Same key for the same licence and expiry date. */
export function renewalTasks(clientId: string, regs: readonly RegistrationLike[], from: Date, to: Date): GeneratedTask[] {
  const out: GeneratedTask[] = [];
  for (const r of regs) {
    const due = new Date(r.expiresOn.getTime() - RENEWAL_LEAD_DAYS * 86_400_000);
    if (due.getTime() > to.getTime() || daysBetween(r.expiresOn, from) > LAPSED_FORGET_DAYS) continue;
    const label = isRegistrationKind(r.kind) ? REGISTRATION_LABEL[r.kind] : REGISTRATION_LABEL.OTHER;
    out.push({
      kind: "LICENCE", title: `Renew ${label}${r.number ? ` ${r.number}` : ""} (runs out ${day(r.expiresOn)})`, sourceKey: `${clientId}:LICENCE:reg-${r.id}-${iso(r.expiresOn)}`, period: iso(r.expiresOn),
      dueDate: due, verified: true, description: `Apply for renewal at least ${RENEWAL_LEAD_DAYS} days before the licence runs out. Attach the new certificate to the client's documents.`,
    });
  }
  return out;
}

/** Where a registration stands: for the screens. */
export function registrationState(expiresOn: Date, today: Date): { state: "ok" | "soon" | "expired"; days: number } {
  const days = daysBetween(today, expiresOn);
  return { state: days < 0 ? "expired" : days <= 60 ? "soon" : "ok", days };
}

// ---- gratuity -----------------------------------------------------------------------------------------------------

export const GRATUITY_YEARS = 5;
const MILESTONES = [0, 30, 60] as const;

/** The day an employee completes five years of service. */
export const gratuityDate = (joinedOn: Date): Date => addMonthsUtc(joinedOn, GRATUITY_YEARS * 12);

/**
 * When to remind: 60 and 30 days before, and on the day. Missing a run catches up with the nearest milestone not yet
 * passed. After the day itself nothing more is said.
 */
export function gratuityMilestone(daysLeft: number): number | null {
  if (daysLeft < 0 || daysLeft > 60) return null;
  return [...MILESTONES].find((m) => m >= daysLeft) ?? null;
}
