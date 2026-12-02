import { db } from "@/lib/db";
import { clientScope, getCtx } from "@/lib/auth/context";
import { audit } from "@/lib/audit";
import { buildProfilesPdf, pdfResponse } from "@/lib/services/sheet-pdf";

// Staff download of the branded, masked profile PDF, exactly what a client would get. ?c=<profile> (repeatable) picks
// candidates; none gives everyone on the requisition who is not rejected.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getCtx();
  if (!ctx || ctx.role === "CLIENT_USER") return new Response("Not found", { status: 404 });
  const { id } = await params;
  const r = await db.requisition.findFirst({ where: { id, consultancyId: ctx.consultancyId, client: clientScope(ctx) }, select: { id: true, clientId: true, consultancyId: true } });
  if (!r) return new Response("Not found", { status: 404 });
  const wanted = new URL(req.url).searchParams.getAll("c").slice(0, 25);
  const rows = await db.profile.findMany({ where: { requisitionId: r.id, ...(wanted.length ? { id: { in: wanted } } : { stage: { not: "REJECTED" } }) }, select: { id: true }, orderBy: { submittedAt: "desc" }, take: 25 });
  const out = await buildProfilesPdf(r, ctx.plan, rows.map((p) => p.id));
  if (!out.ok) return new Response("Not found", { status: 404 });
  await audit(ctx.consultancyId, ctx.userId, "profile_pdf.download", "Requisition", r.id);
  return pdfResponse(out);
}
