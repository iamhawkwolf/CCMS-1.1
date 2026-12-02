import type { Metadata } from "next";
import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { clientScope, requireStaff } from "@/lib/auth/context";
import { moduleOn } from "@/lib/hr/gate";
import { STATUSES, STATUS_LABEL, type EmpStatus } from "@/lib/hr/employee";
import { employeeScope, headcountByClient } from "@/lib/hr/service";
import { Badge, ButtonLink, Card, Empty, PageHeader, fmtDate } from "@/components/ui";
import { STATUS_TONE } from "@/components/status-tone";
import { ModuleOff, PeopleTabs } from "@/components/people-tabs";

export const metadata: Metadata = { title: "Employees" };


export default async function EmployeesPage({ searchParams }: { searchParams: Promise<{ q?: string; client?: string; status?: string; dept?: string; loc?: string }> }) {
  const ctx = await requireStaff();
  if (!(await moduleOn(ctx, "staff_profiles"))) return <ModuleOff name="Staff profiles" />;
  const sp = await searchParams;
  const status = (STATUSES as string[]).includes(sp.status ?? "") ? (sp.status as EmpStatus) : undefined;

  const clients = await db.client.findMany({ where: { ...clientScope(ctx), active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const chosen = clients.find((c) => c.id === sp.client);
  const where: Prisma.EmployeeWhereInput = {
    ...employeeScope(ctx),
    ...(chosen ? { clientId: chosen.id } : {}),
    // "Everyone current" is the default: people who have left are one filter away.
    status: status ?? { not: "EXITED" },
    ...(sp.dept ? { department: { equals: sp.dept, mode: "insensitive" } } : {}),
    ...(sp.loc ? { location: { equals: sp.loc, mode: "insensitive" } } : {}),
    ...(sp.q?.trim() ? { OR: [{ name: { contains: sp.q.trim(), mode: "insensitive" } }, { empCode: { contains: sp.q.trim(), mode: "insensitive" } }, { email: { contains: sp.q.trim(), mode: "insensitive" } }, { phone: { contains: sp.q.trim() } }] } : {}),
  };
  const [employees, facets, headcount] = await Promise.all([
    db.employee.findMany({ where, orderBy: { name: "asc" }, take: 300, include: { client: { select: { name: true } } } }),
    db.employee.findMany({ where: { ...employeeScope(ctx), ...(chosen ? { clientId: chosen.id } : {}) }, select: { department: true, location: true } }),
    headcountByClient(db, ctx),
  ]);
  const uniq = (xs: Array<string | null>) => [...new Set(xs.filter((x): x is string => !!x))].sort();
  const depts = uniq(facets.map((f) => f.department)), locs = uniq(facets.map((f) => f.location));
  const total = [...headcount.values()].reduce((n, h) => n + h.total, 0);

  return (
    <>
      <PageHeader eyebrow="People" title="Employees">
        <ButtonLink href="/app/employees/import">Import from a file</ButtonLink>
        <ButtonLink href="/app/employees/new" primary>Add employee</ButtonLink>
      </PageHeader>
      <PeopleTabs ctx={ctx} active="employees" />

      {clients.length > 0 && (
        <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {clients.map((c) => {
            const h = headcount.get(c.id);
            return (
              <Link key={c.id} href={`/app/employees?client=${c.id}`} className="glass glass-hover p-4" aria-current={chosen?.id === c.id ? "true" : undefined}>
                <div className="num text-3xl leading-none">{h?.total ?? 0}</div>
                <div className="dim mt-1 truncate text-sm">{c.name}</div>
                <div className="faint text-xs">{h?.onboarding ? `${h.onboarding} onboarding` : "headcount"}{h?.onNotice ? ` · ${h.onNotice} on notice` : ""}</div>
              </Link>
            );
          })}
        </div>
      )}

      <form className="mb-4 flex flex-wrap items-end gap-2" action="/app/employees">
        <input className="input" style={{ maxWidth: "16rem" }} name="q" placeholder="Search name, code, email, phone" defaultValue={sp.q ?? ""} aria-label="Search" />
        <select className="input" style={{ maxWidth: "14rem" }} name="client" defaultValue={chosen?.id ?? ""} aria-label="Client"><option value="">All clients</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <select className="input" style={{ maxWidth: "10rem" }} name="status" defaultValue={status ?? ""} aria-label="Status"><option value="">Current staff</option>{STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select>
        <select className="input" style={{ maxWidth: "11rem" }} name="dept" defaultValue={sp.dept ?? ""} aria-label="Department"><option value="">All departments</option>{depts.map((d) => <option key={d}>{d}</option>)}</select>
        <select className="input" style={{ maxWidth: "11rem" }} name="loc" defaultValue={sp.loc ?? ""} aria-label="Location"><option value="">All locations</option>{locs.map((d) => <option key={d}>{d}</option>)}</select>
        <button className="btn btn-sm" type="submit">Filter</button>
        <Link className="btn btn-sm" href="/app/employees">Clear</Link>
      </form>

      {employees.length === 0 ? (
        <Empty title={total === 0 ? "No employees yet" : "No one matches"} hint={total === 0 ? "Add people one by one, or import a spreadsheet saved as CSV. A candidate who joined can become an employee in one click from the joined list." : "Try clearing a filter."} action={<ButtonLink href="/app/employees/new" primary>Add employee</ButtonLink>} />
      ) : (
        <Card>
          <table className="table">
            <thead><tr><th>Name</th><th>Code</th><th>Client</th><th>Designation</th><th>Department</th><th>Location</th><th>Joined</th><th>Status</th></tr></thead>
            <tbody>
              {employees.map((e) => (
                <tr key={e.id}>
                  <td><Link href={`/app/employees/${e.id}`} className="font-semibold">{e.name}</Link></td>
                  <td>{e.empCode ?? ""}</td><td>{e.client.name}</td><td>{e.designation ?? ""}</td><td>{e.department ?? ""}</td><td>{e.location ?? ""}</td>
                  <td>{fmtDate(e.joinedOn)}</td>
                  <td><Badge tone={STATUS_TONE[e.status]}>{STATUS_LABEL[e.status]}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
          {employees.length === 300 && <p className="faint mt-3 text-xs">Showing the first 300. Use the filters to narrow the list.</p>}
        </Card>
      )}
    </>
  );
}
