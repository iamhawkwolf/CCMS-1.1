import Link from "next/link";
import { db } from "@/lib/db";
import { Badge, Card, PageHeader, Stat, fmtDate } from "@/components/ui";
import { requireOwner } from "@/lib/owner/guard";
import { listCustomers } from "@/lib/owner/service";
import { PLAN_LABEL, paymentStatus } from "@/lib/owner/rules";
import { AddCustomerForm } from "./add-customer-form";
import { addCustomerAction, testAlertAction } from "./actions";
import { ActionForm } from "@/components/action-form";
import { STATE_TONE } from "./tone";
import { DEMO_LOGINS, DEMO_PUBLIC_PASSWORD } from "@/lib/demo/mode";

export const dynamic = "force-dynamic";

export default async function OwnerHome({ searchParams }: { searchParams: Promise<{ notice?: string }> }) {
  await requireOwner();
  const { notice } = await searchParams;
  const { rows, demoCount } = await listCustomers(db);
  const now = new Date();
  const withState = rows.map((r) => ({ ...r, pay: paymentStatus(r, now) }));
  const paused = rows.filter((r) => r.status === "SUSPENDED").length;
  const overdue = withState.filter((r) => r.pay.state === "OVERDUE").length;

  return (
    <>
      <PageHeader eyebrow="Owner console" title="Customers" />
      {notice && <p role="status" className="badge b-green mb-4" style={{ textTransform: "none" }}>{notice}</p>}
      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        <Stat label="Customers" value={rows.length} hint={demoCount ? `${demoCount} demo account${demoCount === 1 ? "" : "s"} not listed` : undefined} />
        <Stat label="Overdue" value={overdue} tone={overdue ? "red" : "green"} />
        <Stat label="Paused" value={paused} tone={paused ? "red" : "dim"} />
      </div>

      <Card className="mb-5">
        <h2 className="h-section">Add a customer</h2>
        <p className="dim mb-4 mt-1 text-sm">The first admin gets an email with a one-time link. They choose their own password on it. The link is also shown here once, in case you want to send it another way.</p>
        <AddCustomerForm action={addCustomerAction} />
      </Card>

      <Card className="mb-5">
        <h2 className="h-section">Demo login</h2>
        <p className="dim mb-2 mt-1 text-sm">Page: <Link href="/demologin" className="accent font-semibold">/demologin</Link>. Share the email and password with people you want to show the demo to.</p>
        <p className="text-sm">Email: <span className="font-mono">{DEMO_LOGINS.admin.email}</span></p>
        <p className="text-sm">Password: <span className="font-mono">{DEMO_PUBLIC_PASSWORD}</span></p>
        <p className="faint mt-2 text-xs">Consultant and client demo accounts use {DEMO_LOGINS.consultant.email} and {DEMO_LOGINS.client.email} with the same password.</p>
      </Card>

      <Card className="mb-5">
        <h2 className="h-section">Error alerts</h2>
        <p className="dim mb-3 mt-1 text-sm">{process.env.ERROR_WEBHOOK_URL ? "An alert address is set. Send a test message to check that it reaches your channel." : "No alert address is set yet (ERROR_WEBHOOK_URL in Vercel)."}</p>
        <ActionForm action={testAlertAction} submit="Send test alert" small />
      </Card>

      <Card>
        {rows.length === 0 ? <p className="dim text-sm">No customers yet.</p> : (
          <div style={{ overflowX: "auto" }}>
            <table className="table">
              <thead><tr><th>Name</th><th>Plan</th><th>Status</th><th>Users</th><th>Clients</th><th>Created</th><th>Last sign-in</th><th>Paid until</th><th>Payment</th></tr></thead>
              <tbody>
                {withState.map((r) => (
                  <tr key={r.id}>
                    <td><Link href={`/owner/${r.id}`} className="accent font-semibold">{r.name}</Link>{r.isOwnerAccount && <span className="faint text-xs"> (your account)</span>}</td>
                    <td>{PLAN_LABEL[r.plan]}</td>
                    <td><Badge tone={r.status === "SUSPENDED" ? "red" : "green"}>{r.status === "SUSPENDED" ? "Paused" : "Active"}</Badge></td>
                    <td>{r.users}</td>
                    <td>{r.clients}</td>
                    <td>{fmtDate(r.createdAt)}</td>
                    <td>{r.lastLoginAt ? fmtDate(r.lastLoginAt) : "never"}</td>
                    <td>{fmtDate(r.paidUntil)}</td>
                    <td><Badge tone={STATE_TONE[r.pay.state]}>{r.pay.label}{r.pay.state === "OVERDUE" && r.pay.daysLate > 0 ? ` ${r.pay.daysLate}d` : ""}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
