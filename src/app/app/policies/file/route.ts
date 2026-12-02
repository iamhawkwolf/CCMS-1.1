import { db } from "@/lib/db";
import { getCtx } from "@/lib/auth/context";
import { moduleOn } from "@/lib/hr/gate";
import { versionFile } from "@/lib/hr/policy-service";

// The PDF of one policy or handbook version, for signed-in staff, and only for clients they may see.
export async function GET(req: Request) {
  const ctx = await getCtx();
  if (!ctx || ctx.role === "CLIENT_USER" || !(await moduleOn(ctx, "policies"))) return new Response("Not found", { status: 404 });
  const url = new URL(req.url);
  const kind = url.searchParams.get("kind") === "handbook" ? "handbook" : "policy";
  const file = await versionFile(db, ctx, kind, url.searchParams.get("v") ?? "");
  if (!file) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(file.bytes), { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${file.name.replace(/[^\w.\- ]+/g, "_")}"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
}
