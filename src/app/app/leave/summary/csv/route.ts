import { db } from "@/lib/db";
import { getCtx } from "@/lib/auth/context";
import { moduleOn } from "@/lib/hr/gate";
import { toCsv } from "@/lib/hr/csv";
import { monthKey, parseMonth } from "@/lib/hr/leave";
import { summaryData } from "@/lib/hr/leave-service";
import { istToday } from "@/lib/time";

// The month's leave summary as a spreadsheet, for the payroll hand-off. Staff only, and only clients they may see.
export async function GET(req: Request) {
  const ctx = await getCtx();
  if (!ctx || ctx.role === "CLIENT_USER" || !(await moduleOn(ctx, "leave"))) return new Response("Not found", { status: 404 });
  const url = new URL(req.url);
  const month = parseMonth(url.searchParams.get("month"));
  if (!month) return new Response("Choose a month", { status: 400 });
  const data = await summaryData(db, ctx, url.searchParams.get("client") ?? "", month, istToday(new Date()));
  if (!data) return new Response("Not found", { status: 404 });
  const types = data.types.filter((t) => t.active);
  const rows: Array<Array<string | number | null>> = [["Employee code", "Employee", ...types.flatMap((t) => [`${t.code} taken`, `${t.code} balance`])]];
  for (const e of data.employees) rows.push([e.empCode ?? "", e.name, ...types.flatMap((t) => [data.usage.get(e.id)?.get(t.id) ?? 0, t.paid ? (data.balance.get(`${e.id}:${t.id}`) ?? 0) : ""])]);
  const name = `leave-${data.client.name.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase()}-${monthKey(month)}.csv`;
  return new Response(toCsv(rows), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" } });
}
