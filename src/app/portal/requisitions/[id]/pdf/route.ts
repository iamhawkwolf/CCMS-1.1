import { db } from "@/lib/db";
import { getCtx } from "@/lib/auth/context";
import { isFeatureOn } from "@/lib/features/server";
import { buildProfilesPdf, pdfResponse } from "@/lib/services/sheet-pdf";

// A client user's download of the branded profile PDF: only their own company's requisition, never rejected-then-hidden
// extras. ?c=<profile> gives one candidate; none gives every candidate on the role.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getCtx();
  if (!ctx || ctx.role !== "CLIENT_USER" || !ctx.clientId) return new Response("Not found", { status: 404 });
  if (!(await isFeatureOn("client_portal", ctx.consultancyId, ctx.plan, ctx.clientId))) return new Response("Not found", { status: 404 });
  const { id } = await params;
  const r = await db.requisition.findFirst({ where: { id, clientId: ctx.clientId, consultancyId: ctx.consultancyId }, select: { id: true, clientId: true, consultancyId: true } });
  if (!r) return new Response("Not found", { status: 404 });
  const c = new URL(req.url).searchParams.get("c");
  const ids = c
    ? (await db.profile.findFirst({ where: { id: c, requisitionId: r.id }, select: { id: true } }))?.id ? [c] : []
    : (await db.profile.findMany({ where: { requisitionId: r.id }, select: { id: true } })).map((p) => p.id);
  const out = await buildProfilesPdf(r, ctx.plan, ids);
  if (!out.ok) return new Response("Not found", { status: 404 });
  return pdfResponse(out);
}
