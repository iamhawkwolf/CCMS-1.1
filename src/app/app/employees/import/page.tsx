import type { Metadata } from "next";
import { db } from "@/lib/db";
import { clientScope, requireCan } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { moduleOn } from "@/lib/hr/gate";
import { IMPORT_COLUMNS, IMPORT_LIMIT } from "@/lib/hr/employee";
import { ActionForm } from "@/components/action-form";
import { ModuleOff } from "@/components/people-tabs";
import { Card, Field, PageHeader } from "@/components/ui";
import { importEmployeesAction } from "../actions";

export const metadata: Metadata = { title: "Import employees" };

export default async function ImportEmployeesPage() {
  const ctx = await requireCan("employees.manage");
  if (!(await moduleOn(ctx, "staff_profiles"))) return <ModuleOff name="Staff profiles" />;
  const clients = await db.client.findMany({ where: { ...clientScope(ctx), active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  return (
    <>
      <PageHeader eyebrow="People" title="Import employees from a file" back="/app/employees" />
      <Card className="max-w-3xl">
        <div className="dim mb-4 grid gap-2 text-sm">
          <p>Save your spreadsheet as <strong>CSV</strong> (in Excel: File, Save As, CSV), then upload it here. The first row must name the columns. Up to {IMPORT_LIMIT} people at a time. <a className="underline" href="/app/employees/template">Download an example file</a>.</p>
          <p>Columns: {IMPORT_COLUMNS.map((c) => (c === "annualCtc" && !can(ctx.role, "employees.salary") ? null : <code key={c} className="mr-1.5">{c}</code>))}. Common spellings such as &ldquo;DOJ&rdquo;, &ldquo;Mobile&rdquo; and &ldquo;Employee ID&rdquo; are understood. Dates can be 2026-12-31 or 31/12/2026. {can(ctx.role, "employees.salary") ? "" : "Pay is not imported for your role."}</p>
          <p>Tick &ldquo;Check only&rdquo; first to see which rows have problems without saving anything. Rows with problems are skipped; the rest are imported.</p>
        </div>
        <ActionForm action={importEmployeesAction} submit="Import" encType="multipart/form-data">
          <Field label="Client"><select className="input" name="clientId" required defaultValue=""><option value="" disabled>Choose a client</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="CSV file"><input className="input" name="file" type="file" accept=".csv,text/csv,.txt" required /></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="check" defaultChecked /> Check only, do not save</label>
        </ActionForm>
      </Card>
    </>
  );
}
