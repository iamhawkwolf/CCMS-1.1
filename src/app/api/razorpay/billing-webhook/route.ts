import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { verifyWebhookSignature } from "@/lib/invoicing/rules";
import { billingWebhookSecret, parseBillingEvent } from "@/lib/owner/rules";
import { applyBillingEvent } from "@/lib/owner/service";

export const dynamic = "force-dynamic";

/**
 * Razorpay tells us how a customer's auto-debit (what they pay Banyanroot) is going. This is NOT the payment-link webhook:
 * that one records payments customers' clients make to the customer. In the Razorpay dashboard add a webhook to this address with the events
 * subscription.authenticated, .activated, .charged, .pending, .halted, .cancelled and payment.failed, and put its secret in
 * RAZORPAY_BILLING_WEBHOOK_SECRET. The body is checked against the signature before anything is read. An event seen twice changes nothing.
 */
export async function POST(req: Request): Promise<Response> {
  const secret = billingWebhookSecret();
  if (!secret) return Response.json({ error: "RAZORPAY_BILLING_WEBHOOK_SECRET is not set on the server" }, { status: 503 });
  const raw = await req.text();
  if (!verifyWebhookSignature(raw, req.headers.get("x-razorpay-signature"), secret)) return Response.json({ error: "Bad signature" }, { status: 401 });
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return Response.json({ error: "Not JSON" }, { status: 400 }); }
  const ev = parseBillingEvent(body);
  if (!ev) return Response.json({ ok: true, ignored: true }); // another event: acknowledged so Razorpay stops retrying
  // Razorpay numbers every delivery of an event the same; without that header the body itself identifies it.
  const eventId = req.headers.get("x-razorpay-event-id")?.trim() || `body:${createHash("sha256").update(raw).digest("hex")}`;
  const res = await applyBillingEvent(db, eventId, ev);
  if (!res.applied) {
    if (res.reason === "unknown") console.error("[razorpay-billing] event for an unknown subscription:", ev.type, ev.subscriptionId);
    return Response.json({ ok: true, applied: false, reason: res.reason }); // never retried forever
  }
  const sub = await db.billingSubscription.findFirst({ where: ev.subscriptionId ? { razorpaySubscriptionId: ev.subscriptionId } : { consultancyId: ev.consultancyId ?? "" }, select: { consultancyId: true } });
  if (sub) await audit(sub.consultancyId, null, `billing.${ev.type}`, "BillingSubscription", ev.subscriptionId ?? undefined, { amountPaise: ev.amountPaise ?? null });
  return Response.json({ ok: true, applied: true });
}
