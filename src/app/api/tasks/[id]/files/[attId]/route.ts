import { db } from "@/lib/db";
import { getCtx } from "@/lib/auth/context";
import { audit } from "@/lib/audit";
import { attachmentFile } from "@/lib/tasks/service";

// A file attached to a task, for staff who may see that client. ?download=1 saves instead of showing. Client users never get here.
export async function GET(req: Request, { params }: { params: Promise<{ id: string; attId: string }> }) {
  const ctx = await getCtx();
  if (!ctx || ctx.role === "CLIENT_USER") return new Response("Not found", { status: 404 });
  const { id, attId } = await params;
  const file = await attachmentFile(db, ctx, id, attId);
  if (!file) return new Response("Not found", { status: 404 });
  const download = new URL(req.url).searchParams.get("download") === "1";
  if (download) await audit(ctx.consultancyId, ctx.userId, "task.download", "Task", id, { attachment: attId });
  const inline = !download && file.inline;
  return new Response(new Uint8Array(file.bytes), { headers: { "content-type": file.contentType, "content-disposition": `${inline ? "inline" : "attachment"}; filename="${file.name.replace(/"/g, "")}"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
}
