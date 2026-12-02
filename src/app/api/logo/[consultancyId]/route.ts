import { db } from "@/lib/db";
import { getStore } from "@/lib/storage";

// A logo is not a secret: it appears on public share links and the client portal. It is still read through
// the app, by consultancy id, so the storage key never leaves the server. The page adds ?v=<updated time>,
// so a long cache is safe and a replaced logo shows at once.
export async function GET(_req: Request, { params }: { params: Promise<{ consultancyId: string }> }) {
  const { consultancyId } = await params;
  const c = await db.consultancy.findUnique({ where: { id: consultancyId }, select: { logoKey: true, logoType: true } });
  if (!c?.logoKey || !c.logoType) return new Response("Not found", { status: 404 });
  const data = await getStore().get(c.logoKey).catch(() => null);
  if (!data) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(data), { headers: { "content-type": c.logoType, "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox" } });
}
