import { db } from "@/lib/db";
import { shouldApply, statusForEvent, verifySvix } from "@/lib/email/webhook";

// Resend reports delivery, delay, bounce and spam complaints here. Set RESEND_WEBHOOK_SECRET to the signing secret
// Resend shows for this endpoint, and point the webhook at <APP_URL>/api/email/webhook.
export async function POST(req: Request) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) return new Response("Webhook not configured", { status: 503 });
  const raw = await req.text();
  const ok = verifySvix(secret, { id: req.headers.get("svix-id"), timestamp: req.headers.get("svix-timestamp"), signature: req.headers.get("svix-signature") }, raw);
  if (!ok) return new Response("Bad signature", { status: 401 });

  let evt: { type?: string; data?: { email_id?: string; bounce?: { message?: string }; reason?: string } };
  try { evt = JSON.parse(raw); } catch { return new Response("Bad body", { status: 400 }); }
  const status = evt.type ? statusForEvent(evt.type) : null;
  const id = evt.data?.email_id;
  if (!status || !id) return new Response("Ignored", { status: 200 });

  const row = await db.emailLog.findUnique({ where: { providerMessageId: id }, select: { id: true, status: true } });
  if (row && shouldApply(row.status, status)) {
    const reason = evt.data?.bounce?.message ?? evt.data?.reason ?? null;
    await db.emailLog.update({ where: { id: row.id }, data: { status, ...(reason ? { error: reason.slice(0, 500) } : {}) } });
  }
  return new Response("OK", { status: 200 });
}
