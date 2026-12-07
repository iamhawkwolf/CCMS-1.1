import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { applyPaidEvent } from "@/lib/invoicing/service";
import { parsePaidEvent, verifyWebhookSignature } from "@/lib/invoicing/rules";

export const dynamic = "force-dynamic";

/**
 * Razorpay tells us when a payment link is paid. In the Razorpay dashboard add a webhook to this address with the event
 * "payment_link.paid" and put the same secret in RAZORPAY_WEBHOOK_SECRET. The body is checked against the signature before anything is read.
 * A payment seen twice is recorded once.
 */
export async function POST(req: Request): Promise<Response> {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
  if (!secret) return Response.json({ error: "RAZORPAY_WEBHOOK_SECRET is not set on the server" }, { status: 503 });
  const raw = await req.text();
  if (!verifyWebhookSignature(raw, req.headers.get("x-razorpay-signature"), secret)) return Response.json({ error: "Bad signature" }, { status: 401 });
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return Response.json({ error: "Not JSON" }, { status: 400 }); }
  const ev = parsePaidEvent(body);
  if (!ev) return Response.json({ ok: true, ignored: true }); // another event: acknowledged so Razorpay stops retrying
  const res = await applyPaidEvent(db, ev);
  if (!res.ok) {
    console.error("[razorpay] paid event not applied:", res.error, ev.linkId);
    return Response.json({ ok: true, applied: false, reason: res.error }); // an unknown link is not retried forever
  }
  const inv = await db.invoice.findFirst({ where: { razorpayLinkId: ev.linkId }, select: { id: true, consultancyId: true } });
  if (inv && !res.duplicate) await audit(inv.consultancyId, null, "invoice.payment", "Invoice", inv.id, { amountPaise: res.recordedPaise ?? 0, via: "razorpay" });
  return Response.json({ ok: true, applied: true, duplicate: !!res.duplicate });
}
