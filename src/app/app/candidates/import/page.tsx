import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { requireCan } from "@/lib/auth/context";
import { Badge, Card, ErrorLine, PageHeader, fmtDate } from "@/components/ui";
import { uploadImport } from "../actions";

export const metadata: Metadata = { title: "Import candidates" };

export default async function ImportPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const ctx = await requireCan("candidates.manage");
  const { error } = await searchParams;
  const recent = await db.candidateImport.findMany({ where: { consultancyId: ctx.consultancyId }, orderBy: { createdAt: "desc" }, take: 8, select: { id: true, fileName: true, status: true, createdAt: true } });
  return (
    <>
      <PageHeader eyebrow="Candidates" title="Import from a file" back="/app/candidates" />
      {error && <ErrorLine>{error}</ErrorLine>}
      <Card className="max-w-2xl">
        <p className="dim mb-4 text-sm">Upload a CSV or Excel (.xlsx) sheet with one candidate per row and a header row on top. You match its columns to our fields on the next page, and nothing is created until you confirm. People already in the pool (same phone or email) are skipped, never overwritten, and a report lists every row that was not imported.</p>
        <form action={uploadImport} encType="multipart/form-data" className="flex flex-wrap items-end gap-2">
          <label className="field"><span>File (up to 2 MB and 2,000 rows)</span><input className="input" type="file" name="file" accept=".csv,.xlsx,.txt,text/csv" required /></label>
          <button className="btn btn-primary" type="submit">Read the file</button>
        </form>
        <p className="faint mt-3 text-xs">Tip: format the phone column as Text before saving. If Excel has turned a number into something like 9.8E+09 the digits are already lost, so that row is rejected and listed in the report.</p>
      </Card>
      {recent.length > 0 && (
        <Card className="mt-5 max-w-2xl">
          <h2 className="h-section mb-3">Recent imports</h2>
          <ul className="grid gap-2">
            {recent.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 text-sm">
                <Link href={`/app/candidates/import/${r.id}`} className="hover:underline">{r.fileName}</Link>
                <span className="flex items-center gap-2"><span className="faint text-xs">{fmtDate(r.createdAt)}</span><Badge tone={r.status === "DONE" ? "green" : "blue"}>{r.status === "DONE" ? "Imported" : "Waiting for you"}</Badge></span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
