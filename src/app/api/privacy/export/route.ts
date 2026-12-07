import { db } from "@/lib/db";
import { getCtx } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { audit } from "@/lib/audit";
import { exportPerson, logExport } from "@/lib/privacy/service";

// One person's data as a JSON file, for an admin to hand over on request. Logged. Admin only.
export async function GET(req: Request) {
  const ctx = await getCtx();
  if (!ctx || !can(ctx.role, "privacy.manage")) return new Response("Not found", { status: 404 });
  const u = new URL(req.url);
  const kind = u.searchParams.get("kind"), id = u.searchParams.get("id") ?? "";
  if (kind !== "CANDIDATE" && kind !== "EMPLOYEE") return new Response("Not found", { status: 404 });
  const res = await exportPerson(db, ctx, kind, id);
  if (!res.ok) return new Response("Not found", { status: 404 });
  await logExport(db, ctx, kind, id, res.label);
  await audit(ctx.consultancyId, ctx.userId, "privacy.export", kind === "CANDIDATE" ? "Profile" : "Employee", id);
  return new Response(JSON.stringify(res.data, null, 2), { headers: { "content-type": "application/json; charset=utf-8", "content-disposition": `attachment; filename="${res.fileName}"`, "cache-control": "private, no-store" } });
}
