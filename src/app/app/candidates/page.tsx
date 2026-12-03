import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { MAX_VIEWS_PER_USER } from "@/lib/requisition/list";
import { SORTS, SORT_LABEL, buildCandidateWhere, candidateOrderBy, isFiltered, parseSearch, serializeSearch } from "@/lib/candidate/search";
import { Badge, ButtonLink, Card, Empty, ErrorLine, Notice, PageHeader } from "@/components/ui";
import { deleteSearch, saveSearch } from "./actions";

export const metadata: Metadata = { title: "Candidates" };

const PAGE = 50;

export default async function CandidatesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff();
  const sp = await searchParams;
  const filter = parseSearch(sp);
  const query = serializeSearch(filter);
  const filtered = isFiltered(filter);
  const manage = can(ctx.role, "candidates.manage");
  const flash = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const page = Math.max(1, Math.min(200, Number(flash("page")) || 1));

  const where = buildCandidateWhere(filter, ctx.consultancyId);
  const [rows, total, poolSize, views] = await Promise.all([
    db.candidate.findMany({ where, orderBy: candidateOrderBy(filter.sort), skip: (page - 1) * PAGE, take: PAGE, include: { _count: { select: { profiles: true } } } }),
    db.candidate.count({ where }),
    filtered ? db.candidate.count({ where: { consultancyId: ctx.consultancyId } }) : Promise.resolve(0),
    db.savedView.findMany({ where: { userId: ctx.userId, kind: "candidates" }, orderBy: { name: "asc" } }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const pageHref = (n: number) => `/app/candidates?${[query, n > 1 ? `page=${n}` : ""].filter(Boolean).join("&")}`;
  const num = (n: number | null) => (n === null ? "" : n);

  return (
    <>
      <PageHeader eyebrow="Candidates" title="Your candidate pool">
        {manage && <ButtonLink href="/app/candidates/duplicates">Possible duplicates</ButtonLink>}
        {manage && <ButtonLink href="/app/candidates/resumes">Upload resumes</ButtonLink>}
        {manage && <ButtonLink href="/app/candidates/import">Import from a file</ButtonLink>}
        {manage && <ButtonLink href="/app/candidates/new" primary>Add candidate</ButtonLink>}
      </PageHeader>
      {flash("error") && <ErrorLine>{flash("error")}</ErrorLine>}
      {flash("notice") && <div className="mb-4"><Notice tone="blue">{flash("notice")}</Notice></div>}

      <div className="mb-4 flex flex-wrap items-center gap-2" aria-label="Saved searches">
        <Link href="/app/candidates" className="chip" aria-current={!filtered ? "true" : undefined}>Everyone</Link>
        {views.map((v) => (
          <span key={v.id} className="chip !gap-1" aria-current={v.query === query ? "true" : undefined}>
            <Link href={`/app/candidates${v.query ? `?${v.query}` : ""}`}>{v.name}</Link>
            <form action={deleteSearch.bind(null, v.id)}><button type="submit" className="faint px-1" aria-label={`Delete the search ${v.name}`} title="Delete this search">×</button></form>
          </span>
        ))}
      </div>

      <Card className="mb-5">
        <form method="get" action="/app/candidates" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="field lg:col-span-2"><span>Name, phone, email or company</span><input className="input" name="q" defaultValue={filter.q} placeholder="Priya, 98450, acme" /></label>
          <label className="field"><span>Skills (all of)</span><input className="input" name="skills" defaultValue={filter.skills} placeholder="Tally, GST" /></label>
          <label className="field"><span>Location</span><input className="input" name="location" defaultValue={filter.location} /></label>
          <label className="field"><span>Experience from (years)</span><input className="input" name="expMin" type="number" min={0} defaultValue={num(filter.expMin)} /></label>
          <label className="field"><span>Experience to (years)</span><input className="input" name="expMax" type="number" min={0} defaultValue={num(filter.expMax)} /></label>
          <label className="field"><span>Expected CTC from (₹)</span><input className="input" name="ctcMin" type="number" min={0} defaultValue={num(filter.ctcMin)} /></label>
          <label className="field"><span>Expected CTC to (₹)</span><input className="input" name="ctcMax" type="number" min={0} defaultValue={num(filter.ctcMax)} /></label>
          <label className="field"><span>Tag</span><input className="input" name="tag" defaultValue={filter.tag} placeholder="payroll" /></label>
          <label className="field"><span>Consent</span>
            <select className="input" name="consent" defaultValue={filter.consent}><option value="any">Any</option><option value="recorded">Recorded</option><option value="missing">Not recorded</option></select>
          </label>
          <label className="field"><span>Do not submit</span>
            <select className="input" name="dns" defaultValue={filter.dns}><option value="any">Show everyone</option><option value="hide">Leave them out</option><option value="only">Only them</option></select>
          </label>
          <label className="field"><span>Sort</span>
            <select className="input" name="sort" defaultValue={filter.sort}>{SORTS.map((s) => <option key={s} value={s}>{SORT_LABEL[s]}</option>)}</select>
          </label>
          <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-4">
            <button className="btn btn-primary" type="submit">Search</button>
            {filtered && <Link href="/app/candidates" className="btn">Reset</Link>}
          </div>
        </form>
        {manage && filtered && (
          <form action={saveSearch} className="mt-4 flex flex-wrap items-end gap-2 border-t pt-4" style={{ borderColor: "var(--line)" }}>
            <input type="hidden" name="query" value={query} />
            <label className="field"><span>Keep this search</span><input className="input !w-56" name="name" placeholder="Payroll, Bengaluru" maxLength={40} required /></label>
            <button className="btn btn-sm" type="submit">Save search</button>
            <span className="faint text-xs">Your own, up to {MAX_VIEWS_PER_USER}. Saving the same name again replaces it.</span>
          </form>
        )}
      </Card>

      {rows.length === 0 ? (
        filtered
          ? <Empty title="No candidate matches" hint={`Nothing among ${poolSize} in the pool fits these filters. Try fewer skills or a wider range.`} action={<ButtonLink href="/app/candidates">Reset</ButtonLink>} />
          : <Empty title="The pool is empty" hint="Candidates join the pool when you submit a profile to a requisition. You can also upload their resumes, add them by hand or import a sheet." action={manage ? <ButtonLink href="/app/candidates/new" primary>Add a candidate</ButtonLink> : undefined} />
      ) : (
        <>
          <p className="faint mb-2 text-xs">{total} candidate{total === 1 ? "" : "s"}{filtered ? " match" : ""}</p>
          <Card className="overflow-x-auto !p-2">
            <table className="table">
              <thead><tr><th>Name</th><th>Contact</th><th>Now</th><th>Experience</th><th>Expects</th><th>Skills</th><th>Submitted</th></tr></thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <Link href={`/app/candidates/${c.id}`} className="font-semibold hover:underline">{c.name}</Link>
                      <div className="mt-0.5 flex flex-wrap gap-1">
                        {c.doNotSubmit && <Badge tone="red">Do not submit</Badge>}
                        {!c.consentAt && <Badge tone="dim">No consent record</Badge>}
                        {c.tags.slice(0, 3).map((t) => <Badge key={t} tone="dim">{t}</Badge>)}
                      </div>
                    </td>
                    <td className="dim text-sm">{[c.phone, c.email].filter(Boolean).join(" · ") || <span className="faint">-</span>}</td>
                    <td className="text-sm">{[c.currentCompany, c.location].filter(Boolean).join(" · ") || <span className="faint">-</span>}</td>
                    <td>{c.experienceYears !== null ? `${Number(c.experienceYears)} yrs` : <span className="faint">-</span>}</td>
                    <td>{c.expectedCtc !== null ? `₹${c.expectedCtc.toLocaleString("en-IN")}` : <span className="faint">-</span>}</td>
                    <td className="text-sm">{c.skills.slice(0, 4).join(", ")}{c.skills.length > 4 ? ` +${c.skills.length - 4}` : ""}</td>
                    <td>{c._count.profiles}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          {pages > 1 && (
            <nav className="mt-4 flex items-center justify-center gap-3 text-sm" aria-label="Pages">
              {page > 1 ? <Link className="btn btn-sm" href={pageHref(page - 1)}>Previous</Link> : <span />}
              <span className="faint">Page {page} of {pages}</span>
              {page < pages ? <Link className="btn btn-sm" href={pageHref(page + 1)}>Next</Link> : <span />}
            </nav>
          )}
        </>
      )}
    </>
  );
}
