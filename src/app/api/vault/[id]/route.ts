import { db } from "@/lib/db";
import { getCtx } from "@/lib/auth/context";
import { audit } from "@/lib/audit";
import { clientVisibleWhere, logAccess, staffDocWhere, vaultFile } from "@/lib/vault/service";
import { detectFile } from "@/lib/vault/rules";

// A vault file for someone who is signed in: staff of an assigned client, or a client user for documents marked
// visible to them. ?v=<version> picks an older version, ?download=1 saves instead of showing. Every call is logged.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getCtx();
  if (!ctx) return new Response("Not found", { status: 404 });
  const { id } = await params;
  const url = new URL(req.url);
  const where = ctx.role === "CLIENT_USER" ? (ctx.clientId ? { id, ...clientVisibleWhere(ctx.clientId) } : null) : staffDocWhere(ctx, { id, deletedAt: null });
  if (!where) return new Response("Not found", { status: 404 });
  const doc = await db.vaultDoc.findFirst({ where, select: { id: true, currentVersion: true, category: true, employeeId: true, consultancyId: true } });
  if (!doc || (ctx.role === "CLIENT_USER" && doc.consultancyId !== ctx.consultancyId)) return new Response("Not found", { status: 404 });
  const wanted = Number(url.searchParams.get("v")) || doc.currentVersion;
  // Client users only ever get the current version: older ones may hold things that were replaced on purpose.
  const version = await db.vaultVersion.findFirst({ where: { docId: id, version: ctx.role === "CLIENT_USER" ? doc.currentVersion : wanted } });
  if (!version) return new Response("Not found", { status: 404 });
  const data = await vaultFile(version.fileKey);
  if (!data) return new Response("Not found", { status: 404 });

  const download = url.searchParams.get("download") === "1";
  await logAccess(db, { docId: id, versionId: version.id, userId: ctx.userId, action: download ? "download" : "view" });
  if (download && doc.employeeId) await audit(ctx.consultancyId, ctx.userId, "vault.download", "VaultDoc", id, { version: version.version });
  const inline = !download && (detectFile(version.fileName, new Uint8Array(data))?.inline ?? false);
  return new Response(new Uint8Array(data), { headers: { "content-type": version.contentType, "content-disposition": `${inline ? "inline" : "attachment"}; filename="${version.fileName.replace(/"/g, "")}"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
}
