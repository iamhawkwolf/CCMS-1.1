import type { Metadata } from "next";
import { db } from "@/lib/db";
import { clientScope, requireCan } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { moduleOn } from "@/lib/hr/gate";
import { ActionForm } from "@/components/action-form";
import { EmployeeFields } from "@/components/employee-fields";
import { ModuleOff } from "@/components/people-tabs";
import { Card, Empty, Field, PageHeader } from "@/components/ui";
import { createEmployeeAction } from "../actions";

export const metadata: Metadata = { title: "Add employee" };

export default async function NewEmployeePage({ searchParams }: { searchParams: Promise<{ client?: string }> }) {
  const ctx = await requireCan("employees.manage");
  if (!(await moduleOn(ctx, "staff_profiles"))) return <ModuleOff name="Staff profiles" />;
  const { client } = await searchParams;
  const clients = await db.client.findMany({ where: { ...clientScope(ctx), active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  return (
    <>
      <PageHeader eyebrow="People" title="Add an employee" back="/app/employees" />
      {clients.length === 0 ? <Empty title="Add a client first" hint="Employees belong to a client company." /> : (
        <Card className="max-w-3xl">
          <ActionForm action={createEmployeeAction} submit="Add employee">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Client"><select className="input" name="clientId" required defaultValue={client ?? ""}><option value="" disabled>Choose a client</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
              <Field label="Status"><select className="input" name="status" defaultValue="ACTIVE"><option value="ACTIVE">Active</option><option value="ONBOARDING">Onboarding</option></select></Field>
            </div>
            <EmployeeFields withSalary={can(ctx.role, "employees.salary")} />
          </ActionForm>
        </Card>
      )}
    </>
  );
}
