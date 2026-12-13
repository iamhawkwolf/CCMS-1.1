import { db } from "@/lib/db";
import { getCtx } from "@/lib/auth/context";
import { audit } from "@/lib/audit";
import { toCsv } from "@/lib/hr/csv";
import { cleanDay, exportFileName, isExportKind, withBom } from "@/lib/search/rules";
import { signFlash } from "@/lib/flash";
import { exportSheet } from "@/lib/search/service";
import { istDateKey } from "@/lib/time";

export const dynamic = "force-dynamic";

/** A list as a CSV file for Excel (T26.2), for staff, limited to the clients they may see. Each download is written to the audit log. */
export async function GET(req: Request, { params }: { params: Promise<{ kind: string }> }) {
  const ctx = await getCtx();
  if (!ctx || ctx.role === "CLIENT_USER") return new Response("Not found", { status: 404 });
  const { kind } = await params;
  if (!isExportKind(kind)) return new Response("Not found", { status: 404 });
  const q = new URL(req.url).searchParams;
  const clientId = q.get("client") || undefined;
  if (clientId) {
    const ok = await db.client.findFirst({ where: { id: clientId, consultancyId: ctx.consultancyId }, select: { id: true } });
    if (!ok) return new Response("Not found", { status: 404 });
  }
  const filters = { clientId, from: cleanDay(q.get("from")), to: cleanDay(q.get("to")) };
  const res = await exportSheet(db, ctx, kind, filters);
  if (!res.ok) return Response.redirect(new URL(signFlash(`/app/export?error=${encodeURIComponent(res.error)}`), req.url), 303);
  await audit(ctx.consultancyId, ctx.userId, "export.download", "Export", kind, { kind, rows: res.sheet.rows.length, client: clientId ?? null, from: filters.from, to: filters.to });
  const csv = withBom(toCsv([res.sheet.header, ...res.sheet.rows]));
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${exportFileName(kind, istDateKey(new Date()))}"${res.truncated ? "" : ""}`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      ...(res.truncated ? { "x-export-truncated": "true" } : {}),
    },
  });
}
