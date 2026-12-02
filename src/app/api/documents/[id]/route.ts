import { db } from "@/lib/db";
import { clientScope, getCtx } from "@/lib/auth/context";
import { audit } from "@/lib/audit";
import { getStore } from "@/lib/storage";

// A generated letter, for staff who can see its client. ?download=1 saves it instead of showing it in the page.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getCtx();
  if (!ctx || ctx.role === "CLIENT_USER") return new Response("Not found", { status: 404 });
  const { id } = await params;
  const doc = await db.generatedDoc.findFirst({ where: { id, consultancyId: ctx.consultancyId, client: clientScope(ctx) }, select: { id: true, fileKey: true, fileName: true } });
  if (!doc) return new Response("Not found", { status: 404 });
  const data = await getStore().get(doc.fileKey).catch(() => null);
  if (!data) return new Response("Not found", { status: 404 });
  const download = new URL(req.url).searchParams.get("download") === "1";
  if (download) await audit(ctx.consultancyId, ctx.userId, "document.download", "GeneratedDoc", doc.id);
  return new Response(new Uint8Array(data), { headers: { "content-type": "application/pdf", "content-disposition": `${download ? "attachment" : "inline"}; filename="${doc.fileName}"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
}
