// Delivery, bounce and complaint reports from Resend arrive as signed webhooks (Svix format). Pure helpers:
// the route verifies the signature, then maps each event to a log status.
import { createHmac, timingSafeEqual } from "node:crypto";
import type { EmailStatus } from "@prisma/client";

const TOLERANCE_S = 5 * 60;

export interface SvixHeaders { id: string | null; timestamp: string | null; signature: string | null }

/** True when one of the signatures in the header matches `HMAC-SHA256(secret, "<id>.<timestamp>.<body>")` and the timestamp is recent. */
export function verifySvix(secret: string, h: SvixHeaders, rawBody: string, nowMs = Date.now()): boolean {
  if (!h.id || !h.timestamp || !h.signature) return false;
  const ts = Number(h.timestamp);
  if (!Number.isFinite(ts) || Math.abs(nowMs / 1000 - ts) > TOLERANCE_S) return false;
  const key = Buffer.from(secret.startsWith("whsec_") ? secret.slice(6) : secret, "base64");
  const expected = createHmac("sha256", key).update(`${h.id}.${h.timestamp}.${rawBody}`).digest();
  return h.signature.split(" ").some((part) => {
    const [version, sig] = part.split(",");
    if (version !== "v1" || !sig) return false;
    const got = Buffer.from(sig, "base64");
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}

const EVENT_STATUS: Record<string, EmailStatus> = {
  "email.sent": "SENT",
  "email.delivered": "DELIVERED",
  "email.delivery_delayed": "DELAYED",
  "email.bounced": "BOUNCED",
  "email.complained": "COMPLAINED",
  "email.failed": "FAILED",
};

export const statusForEvent = (type: string): EmailStatus | null => EVENT_STATUS[type] ?? null;

const RANK: Record<EmailStatus, number> = { LOGGED: 0, DEMO: 0, SUPPRESSED: 0, FAILED: 1, SENT: 1, DELAYED: 2, DELIVERED: 3, BOUNCED: 4, COMPLAINED: 5 };

/** Events can arrive out of order. A bounce or complaint is never overwritten by a later "delivered" or "delayed". */
export const shouldApply = (current: EmailStatus, incoming: EmailStatus): boolean => RANK[incoming] >= RANK[current];
