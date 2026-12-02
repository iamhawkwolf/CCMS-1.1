import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireCan } from "@/lib/auth/context";
import { CONSENT_LABEL, CONSENT_METHODS } from "@/lib/candidate/fields";
import { IMPORT_FIELDS, checkMapping, guessMapping, type Mapping } from "@/lib/candidate/import";
import { loadExistingKeys, previewImport, type ImportResult } from "@/lib/services/candidate";
import { Badge, ButtonLink, Card, ErrorLine, Field, Notice, PageHeader } from "@/components/ui";
import { confirmImport } from "../../actions";

export const metadata: Metadata = { title: "Import candidates" };

export default async function ImportReview({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireCan("candidates.manage");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const imp = await db.candidateImport.findFirst({ where: { id, consultancyId: ctx.consultancyId } });
  if (!imp) notFound();
  const headers = imp.headers as string[];
  const rows = imp.rows as string[][];

  if (imp.status === "DONE") {
    const result = (imp.result ?? {}) as Partial<ImportResult>;
    return (
      <>
        <PageHeader eyebrow="Candidates" title="Import finished" back="/app/candidates/import" />
        <Card className="max-w-2xl">
          <p className="text-sm">{imp.fileName}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Badge tone="green">{result.created ?? 0} added</Badge>
            <Badge tone="dim">{result.skippedDuplicates ?? 0} already in the pool</Badge>
            <Badge tone={result.errors ? "red" : "dim"}>{result.errors ?? 0} could not be read</Badge>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <ButtonLink href="/app/candidates?sort=recent" primary>See the pool</ButtonLink>
            {(result.skippedDuplicates || result.errors) ? <a className="btn" href={`/api/candidates/import/${id}/report`}>Download the report of skipped rows</a> : null}
          </div>
        </Card>
      </>
    );
  }

  // The person's choices come back through the address if the form was refused; otherwise start from our guess.
  const mapping: Mapping = guessMapping(headers);
  const preview = previewImport(rows, mapping, await loadExistingKeys(ctx.consultancyId));
  const today = new Date().toISOString().slice(0, 10);
  const sample = rows.slice(0, 5);

  return (
    <>
      <PageHeader eyebrow="Candidates" title="Match the columns" back="/app/candidates/import" />
      {sp.error && <ErrorLine>{sp.error}</ErrorLine>}
      <div className="mb-4"><Notice tone="blue">{imp.fileName}: {rows.length} row{rows.length === 1 ? "" : "s"}. We guessed the columns below; change any that are wrong. With these guesses, {preview.toCreate.length} would be added, {preview.duplicates.length} skipped as already in the pool and {preview.errors.length} could not be read.</Notice></div>

      <form action={confirmImport.bind(null, id)} className="grid max-w-4xl gap-5">
        <Card>
          <h2 className="h-section mb-3">Which column is which?</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {IMPORT_FIELDS.map((f) => (
              <Field key={f.key} label={`${f.label}${"required" in f && f.required ? " (needed)" : ""}`}>
                <select className="input" name={`map_${f.key}`} defaultValue={mapping[f.key] === undefined ? "" : String(mapping[f.key])}>
                  <option value="">Do not import</option>
                  {headers.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
                </select>
              </Field>
            ))}
          </div>
          {checkMapping(mapping) && <p className="faint mt-3 text-xs">We could not find a name column. Choose it above.</p>}
        </Card>

        <Card className="overflow-x-auto !p-2">
          <h2 className="h-section mb-2 px-3 pt-2">First rows of the file</h2>
          <table className="table">
            <thead><tr>{headers.map((h, i) => <th key={i}>{h || `Column ${i + 1}`}</th>)}</tr></thead>
            <tbody>{sample.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className="text-sm">{c}</td>)}</tr>)}</tbody>
          </table>
        </Card>

        <Card>
          <h2 className="h-section mb-1">Consent</h2>
          <p className="dim mb-3 text-sm">We keep a record of how and when these people agreed to us holding their details. It is stored on every candidate this import creates.</p>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="How was it given?"><select className="input" name="method" defaultValue="EMAIL">{CONSENT_METHODS.map((m) => <option key={m} value={m}>{CONSENT_LABEL[m]}</option>)}</select></Field>
            <Field label="Date"><input className="input" type="date" name="date" max={today} defaultValue={today} required /></Field>
            <Field label="Note (optional)"><input className="input" name="note" maxLength={300} placeholder="Collected at the 2026 job fair" /></Field>
          </div>
          <label className="mt-3 flex items-start gap-2 text-sm"><input type="checkbox" name="attest" value="yes" className="mt-1" /> I confirm the people in this file have agreed to us holding their details and contacting them about jobs.</label>
        </Card>

        <div className="flex flex-wrap gap-2">
          <button className="btn btn-primary" type="submit">Import the candidates</button>
          <Link href="/app/candidates/import" className="btn">Cancel</Link>
        </div>
      </form>
    </>
  );
}
