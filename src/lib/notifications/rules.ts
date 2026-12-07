// The notifications engine's decisions (T25), pure: whether a queued message goes out now, waits, or is dropped; the plain-words reason for a
// failure; and how the inbox groups messages. The outbox itself (queue, claim, retry) is in src/lib/notify.ts.
import { istHour } from "@/lib/time";
import { inQuietHours, type PrefInput } from "@/lib/portal/prefs";

const IST_MS = 330 * 60_000;

/** The next moment (Indian time) when the clock reads `hour`:00. */
export function nextHourAt(now: Date, hour: number): Date {
  const s = new Date(now.getTime() + IST_MS);
  let t = Date.UTC(s.getUTCFullYear(), s.getUTCMonth(), s.getUTCDate(), hour, 0, 0);
  if (t <= s.getTime()) t += 86_400_000;
  return new Date(t - IST_MS);
}

export type Decision = { action: "send" } | { action: "defer"; until: Date; reason: string } | { action: "skip"; reason: string };

/**
 * Should this email or WhatsApp message go out now? In-app notices are never held. `prefs` is null for someone without a login (a candidate,
 * a client contact): only an opt-out can stop them. Quiet hours hold a message until they end; a switched-off channel or a muted message drops it.
 */
export function decide(i: { channel: "EMAIL" | "WHATSAPP" | "IN_APP"; template: string; prefs: PrefInput | null; optedOut: boolean; now: Date }): Decision {
  if (i.channel === "IN_APP") return { action: "send" };
  if (i.optedOut) return { action: "skip", reason: i.channel === "EMAIL" ? "Recipient unsubscribed from emails" : "Recipient opted out (replied STOP)" };
  const p = i.prefs;
  if (!p) return { action: "send" };
  if (i.channel === "EMAIL" && !p.emailOn) return { action: "skip", reason: "Recipient turned email off in their notification settings" };
  if (i.channel === "WHATSAPP" && !p.whatsappOn) return { action: "skip", reason: "Recipient turned WhatsApp off in their notification settings" };
  if (p.mutedTemplates.includes(i.template)) return { action: "skip", reason: "Recipient muted this kind of message" };
  if (p.quietEnd !== null && inQuietHours(istHour(i.now), p.quietStart, p.quietEnd)) return { action: "defer", until: nextHourAt(i.now, p.quietEnd), reason: "Held for the recipient's quiet hours" };
  return { action: "send" };
}

// ---- failures in plain words (T25.3) ---------------------------------------------------------------------------------------------

export interface Explained { what: string; fix: string | null; /** A retry can only help if this is true. */ retryable: boolean }

/** Turns the raw error stored on a message into something a person can act on. */
export function explainError(channel: string, error: string | null): Explained {
  const e = (error ?? "").trim();
  const l = e.toLowerCase();
  if (!e) return { what: "No reason was recorded", fix: null, retryable: true };
  if (l.includes("whatsapp provider not configured")) return { what: "WhatsApp is not connected yet", fix: "Add the WhatsApp Cloud API keys to the server settings (see docs/notifications-setup.md), then retry.", retryable: true };
  if (l.includes("email is not set up")) return { what: "Email is not connected yet", fix: "Add the email provider key to the server settings (see docs/notifications-setup.md), then retry.", retryable: true };
  if (l.includes("invalid phone")) return { what: "The phone number is not a valid Indian mobile number", fix: "Correct the number on the person's record. Retrying will not help until it is fixed.", retryable: false };
  if (l.includes("bounced") || l.includes("complain")) return { what: "This email address bounced or reported us as spam before", fix: "Ask for a different address. We do not email it again.", retryable: false };
  if (l.includes("opted out") || l.includes("unsubscribed") || l.includes("turned") || l.includes("muted")) return { what: "The recipient chose not to receive this", fix: null, retryable: false };
  if (l.includes("switched off")) return { what: "The feature is switched off for this client", fix: "Switch it on in Settings > Features if you want these sent.", retryable: false };
  if (/\b132001\b|template.*(not exist|not approved|does not exist)/.test(l)) return { what: "WhatsApp rejected the message template", fix: "The template is not approved in Meta yet. Run `npm run templates:print`, submit it in WhatsApp Manager, and retry once it is approved.", retryable: true };
  if (/\b131026\b|not a whatsapp|undeliverable|not on whatsapp/.test(l)) return { what: "That number is not on WhatsApp", fix: "Check the number, or send by email instead.", retryable: false };
  if (/\b131047\b|re-engagement|24 hour/.test(l)) return { what: "WhatsApp only allows approved templates outside a 24-hour chat", fix: null, retryable: false };
  if (/\b(401|403)\b|unauthor|access token|invalid.*(key|token)/.test(l)) return { what: `The ${channel === "EMAIL" ? "email" : "WhatsApp"} provider refused our key`, fix: "Check the key in the server settings; it may have expired or been revoked. Then retry.", retryable: true };
  if (/\b429\b|rate limit|too many/.test(l)) return { what: "The provider asked us to slow down", fix: "It will go out on a later try.", retryable: true };
  if (/timeout|timed out|econn|enotfound|network|fetch failed|\b5\d\d\b/.test(l)) return { what: "The provider could not be reached", fix: "Usually temporary. It is retried automatically; use Retry to try again now.", retryable: true };
  return { what: e.slice(0, 200), fix: null, retryable: true };
}

// ---- the inbox (T25.6) ------------------------------------------------------------------------------------------------------------

export const KINDS = ["deadlines", "hiring", "billing", "people", "other"] as const;
export type Kind = (typeof KINDS)[number];
export const KIND_LABEL: Record<Kind, string> = { deadlines: "Deadlines and tasks", hiring: "Hiring", billing: "Billing and reports", people: "People", other: "Other" };
export const isKind = (v: string): v is Kind => (KINDS as readonly string[]).includes(v);

const KIND_OF: Record<string, Kind> = {
  compliance_alert: "deadlines", task_assigned: "deadlines", task_mention: "deadlines", task_reminder: "deadlines",
  new_profile_submitted: "hiring", profile_review_reminder: "hiring", profile_stage_changed: "hiring", client_reviewed_profile: "hiring", requisition_raised: "hiring",
  invoice_reminder: "billing", invoice_overdue: "billing", monthly_report: "billing",
  doc_request: "people", doc_request_reminder: "people", welcome_day_one: "people", leave_link: "people", leave_decision: "people", policy_ack: "people", policy_ack_reminder: "people", hr_reminder: "other",
};
export const kindOf = (template: string): Kind => KIND_OF[template] ?? "other";
export const templatesOfKind = (k: Kind): string[] => Object.entries(KIND_OF).filter(([, v]) => v === k).map(([t]) => t);

/** The messages a staff member can mute for email and WhatsApp. */
export const STAFF_MUTABLE = [
  { key: "compliance_alert", label: "Compliance deadline alerts" },
  { key: "task_assigned", label: "Tasks given to me" },
  { key: "task_mention", label: "Mentions in task comments" },
  { key: "hr_reminder", label: "Other reminders (billing, HR, reports)" },
] as const;

export const PAGE_SIZE = 30;
