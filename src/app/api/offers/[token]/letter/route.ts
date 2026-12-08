import { db } from "@/lib/db";
import { consultancyPaused, pausedResponse } from "@/lib/owner/paused";
import { verifyToken } from "@/lib/auth/tokens";
import { getStore } from "@/lib/storage";

// The candidate's own offer letter, through the signed link they were sent, and only once the offer has gone to them.
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const id = verifyToken("offer", token);
  const o = id ? await db.offer.findUnique({ where: { id }, select: { consultancyId: true, status: true, docId: true } }) : null;
  if (!o || !o.docId || (o.status !== "SENT" && o.status !== "ACCEPTED")) return new Response("Not found", { status: 404 });
  if (await consultancyPaused(o.consultancyId)) return pausedResponse();
  const doc = await db.generatedDoc.findFirst({ where: { id: o.docId, consultancyId: o.consultancyId }, select: { fileKey: true, fileName: true } });
  const data = doc ? await getStore().get(doc.fileKey).catch(() => null) : null;
  if (!doc || !data) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(data), { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${doc.fileName.replace(/[^\w.\- ]/g, "_")}"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
}
