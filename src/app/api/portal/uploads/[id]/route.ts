import { db } from "@/lib/db";
import { getCtx } from "@/lib/auth/context";
import { uploadFor } from "@/lib/portal/service";
import { getStore } from "@/lib/storage";

// A file a client sent through the portal, for someone who is signed in: the staff of that client, or the client's own users.
// Anyone else gets the same "Not found" as a file that does not exist.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getCtx();
  if (!ctx) return new Response("Not found", { status: 404 });
  const { id } = await params;
  const row = await uploadFor(db, ctx, id);
  if (!row) return new Response("Not found", { status: 404 });
  const data = await getStore().get(row.fileKey);
  if (!data) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(data), {
    headers: {
      "content-type": row.contentType,
      "content-disposition": `attachment; filename="${row.fileName.replace(/["\r\n]/g, "")}"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
