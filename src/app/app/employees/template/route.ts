import { getCtx } from "@/lib/auth/context";
import { TEMPLATE_CSV } from "@/lib/hr/employee";

// A one-row example file to start an import from. The first row names the columns.
export async function GET() {
  const ctx = await getCtx();
  if (!ctx || ctx.role === "CLIENT_USER") return new Response("Not found", { status: 404 });
  return new Response(TEMPLATE_CSV, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="employees-template.csv"', "cache-control": "no-store" } });
}
