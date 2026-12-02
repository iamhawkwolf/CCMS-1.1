import { db } from "@/lib/db";
import { getCtx } from "@/lib/auth/context";
import { getStore } from "@/lib/storage";

// A signature image is private: the person it belongs to, and admins of the same consultancy (who print it on letters).
export async function GET(_req: Request, { params }: { params: Promise<{ userId: string }> }) {
  const ctx = await getCtx();
  if (!ctx || ctx.role === "CLIENT_USER") return new Response("Not found", { status: 404 });
  const { userId } = await params;
  if (userId !== ctx.userId && ctx.role !== "ADMIN") return new Response("Not found", { status: 404 });
  const u = await db.user.findFirst({ where: { id: userId, consultancyId: ctx.consultancyId }, select: { signatureKey: true, signatureType: true } });
  if (!u?.signatureKey || !u.signatureType) return new Response("Not found", { status: 404 });
  const data = await getStore().get(u.signatureKey).catch(() => null);
  if (!data) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(data), { headers: { "content-type": u.signatureType, "cache-control": "private, no-store", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox" } });
}
