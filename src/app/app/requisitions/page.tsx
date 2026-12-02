import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { requisitionClientIds } from "@/lib/services/requisition-admin";
import { MAX_VIEWS_PER_USER, SORTS, SORT_LABEL, buildWhere, orderByFor, parseListQuery, serializeListQuery } from "@/lib/requisition/list";
import { AGE_BANDS, PRIORITY_LABEL, STATUSES, STATUS_LABEL, ageDays, deadlineDays, isOverdue } from "@/lib/requisition/rules";
import { Badge, ButtonLink, Card, Empty, ErrorLine, Notice, PageHeader, fmtDate } from "@/components/ui";
import { deleteView, saveView } from "./actions";

export const metadata: Metadata = { title: "Requisitions" };

const LIMIT = 200;

export default async function RequisitionsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireStaff();
  const sp = await searchParams;
  const filter = parseListQuery(sp);
  const query = serializeListQuery(filter);
  const now = new Date();
  const manage = can(ctx.role, "requisitions.manage");
  const flash = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);

  const clientIds = await requisitionClientIds(ctx);
  const [reqs, clients, staff, views] = await Promise.all([
    db.requisition.findMany({
      where: buildWhere(filter, { clientIds, meId: ctx.userId }, now),
      orderBy: orderByFor(filter.sort),
      take: LIMIT,
      include: { client: { select: { name: true } }, owner: { select: { name: true } }, profiles: { select: { stage: true } } },
    }),
    db.client.findMany({ where: { id: { in: clientIds } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.user.findMany({ where: { consultancyId: ctx.consultancyId, active: true, role: { in: ["ADMIN", "CONSULTANT"] }, assignments: { some: { clientId: { in: clientIds } } } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.savedView.findMany({ where: { userId: ctx.userId, kind: "requisitions" }, orderBy: { name: "asc" } }),
  ]);

  const filtered = query !== "";
  const viewHref = (q: string) => `/app/requisitions${q ? `?${q}` : ""}`;

  return (
    <>
      <PageHeader eyebrow="Requisitions" title="Hiring across your clients">
        {manage && <ButtonLink href="/app/requisitions/new" primary>New requisition</ButtonLink>}
      </PageHeader>
      {flash("error") && <ErrorLine>{flash("error")}</ErrorLine>}
      {flash("notice") && <div className="mb-4"><Notice tone="blue">{flash("notice")}</Notice></div>}

      <div className="mb-4 flex flex-wrap items-center gap-2" aria-label="Saved views">
        <Link href="/app/requisitions" className="chip" aria-current={!filtered ? "true" : undefined}>Active</Link>
        {views.map((v) => (
          <span key={v.id} className="chip !gap-1" aria-current={v.query === query ? "true" : undefined}>
            <Link href={viewHref(v.query)}>{v.name}</Link>
            <form action={deleteView.bind(null, v.id)}><button type="submit" className="faint px-1" aria-label={`Delete the view ${v.name}`} title="Delete this view">×</button></form>
          </span>
        ))}
      </div>

      <Card className="mb-5">
        <form method="get" action="/app/requisitions" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="field"><span>Client</span>
            <select className="input" name="client" defaultValue={filter.client ?? ""}><option value="">All clients</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          </label>
          <label className="field"><span>Status</span>
            <select className="input" name="status" defaultValue={filter.status}>
              <option value="active">Open and on hold</option>
              <option value="all">Every status</option>
              {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
            </select>
          </label>
          <label className="field"><span>Recruiter</span>
            <select className="input" name="owner" defaultValue={filter.owner}>
              <option value="any">Anyone</option><option value="me">Me</option><option value="none">Not assigned</option>
              {staff.filter((s) => s.id !== ctx.userId).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <label className="field"><span>Age (open and on hold)</span>
            <select className="input" name="age" defaultValue={filter.age}><option value="any">Any age</option>{AGE_BANDS.map((b) => <option key={b.key} value={b.key}>{b.label}</option>)}</select>
          </label>
          <label className="field"><span>Sort</span>
            <select className="input" name="sort" defaultValue={filter.sort}>{SORTS.map((s) => <option key={s} value={s}>{SORT_LABEL[s]}</option>)}</select>
          </label>
          <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" name="overdue" value="1" defaultChecked={filter.overdue} /> Past deadline only</label>
          <div className="flex items-end gap-2 sm:col-span-2">
            <button className="btn btn-primary" type="submit">Apply</button>
            {filtered && <Link href="/app/requisitions" className="btn">Reset</Link>}
          </div>
        </form>
        {manage && (
          <form action={saveView} className="mt-4 flex flex-wrap items-end gap-2 border-t pt-4" style={{ borderColor: "var(--line)" }}>
            <input type="hidden" name="query" value={query} />
            <label className="field"><span>Keep this filter as a view</span><input className="input !w-56" name="name" placeholder="My open roles" maxLength={40} required /></label>
            <button className="btn btn-sm" type="submit">Save view</button>
            <span className="faint text-xs">Your own, up to {MAX_VIEWS_PER_USER}. Saving the same name again replaces it.</span>
          </form>
        )}
      </Card>

      {reqs.length === 0 ? (
        filtered
          ? <Empty title="Nothing matches these filters" hint="Widen the status or age, or reset the filters." action={<ButtonLink href="/app/requisitions">Reset filters</ButtonLink>} />
          : <Empty title="No requisitions yet" hint="Log a requisition from a call, or let clients raise them in the portal." />
      ) : (
        <Card className="overflow-x-auto !p-2">
          <table className="table">
            <thead><tr><th>Role</th><th>Client</th><th>Status</th><th>Recruiter</th><th>Profiles</th><th>Awaiting client</th><th>Deadline</th><th>Age</th></tr></thead>
            <tbody>
              {reqs.map((r) => {
                const waiting = r.profiles.filter((p) => p.stage === "SUBMITTED").length;
                const age = ageDays(r.createdAt, r.status === "CLOSED" || r.status === "CANCELLED" ? (r.closedAt ?? r.statusChangedAt) : null, now);
                const live = r.status === "OPEN" || r.status === "ON_HOLD";
                const left = deadlineDays(r, now);
                return (
                  <tr key={r.id}>
                    <td>
                      <Link href={`/app/requisitions/${r.id}`} className="font-semibold hover:underline">{r.title}</Link>
                      <div className="faint text-xs">{[`${r.openings} opening${r.openings > 1 ? "s" : ""}`, r.location, r.priority !== "NORMAL" ? `${PRIORITY_LABEL[r.priority]} priority` : null].filter(Boolean).join(" · ")}</div>
                    </td>
                    <td>{r.client.name}</td>
                    <td><Badge tone={r.status === "OPEN" ? "green" : r.status === "ON_HOLD" ? "blue" : "dim"}>{STATUS_LABEL[r.status]}</Badge></td>
                    <td>{r.owner?.name ?? <span className="faint">Not assigned</span>}</td>
                    <td>{r.profiles.length}</td>
                    <td>{waiting ? <Badge tone="blue">{waiting} to review</Badge> : <span className="faint">-</span>}</td>
                    <td>
                      {r.deadline ? (isOverdue(r, now) ? <Badge tone="red">{-left!}d overdue</Badge> : <span className="dim text-sm">{fmtDate(r.deadline)}</span>) : <span className="faint">-</span>}
                    </td>
                    <td>{live ? <Badge tone={age >= 60 ? "red" : age >= 30 ? "blue" : "dim"}>{age}d</Badge> : <span className="dim text-sm" title="Days from logged to filled or cancelled">{age}d</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}
      {reqs.length === LIMIT && <p className="faint mt-3 text-xs">Showing the first {LIMIT}. Narrow the filters to see the rest.</p>}
    </>
  );
}
