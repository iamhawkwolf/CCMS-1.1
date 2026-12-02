import { db } from "@/lib/db";
import { getCtx } from "@/lib/auth/context";
import { previewPdf } from "@/lib/docs/service";

// Makes a sample PDF from what is in the editor right now (not yet saved), using your real letterhead.
export async function POST(req: Request) {
  const ctx = await getCtx();
  if (!ctx || ctx.role === "CLIENT_USER") return new Response("Not found", { status: 404 });
  const form = await req.formData();
  const title = String(form.get("title") ?? "");
  const body = String(form.get("body") ?? "");
  if (title.length > 500 || body.length > 60_000) return new Response("Too long", { status: 413 });
  const res = await previewPdf(db, ctx, title, body);
  if (!res.ok) return new Response(res.issues.map((i) => `${i.line ? `Line ${i.line}` : "Title"}: ${i.message}`).join("\n"), { status: 400, headers: { "content-type": "text/plain; charset=utf-8" } });
  return new Response(new Uint8Array(res.bytes), { headers: { "content-type": "application/pdf", "content-disposition": 'inline; filename="preview.pdf"', "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
}
