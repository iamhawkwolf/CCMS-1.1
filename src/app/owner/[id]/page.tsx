import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { ActionForm } from "@/components/action-form";
import { CopyButton } from "@/components/copy-button";
import { Badge, Card, Field, Notice, PageHeader, fmtDate } from "@/components/ui";
import { formatRupees } from "@/lib/billing/gst";
import { requireOwner } from "@/lib/owner/guard";
import { razorpayReady } from "@/lib/owner/razorpay";
import { BILLING_GRACE_DAYS, PLANS, PLAN_LABEL, PLAN_PRICE_PAISE, paymentStatus } from "@/lib/owner/rules";
import { platformOwnerEmails } from "@/lib/compliance/platform";
import { deleteBlocker } from "@/lib/owner/service";
import { deleteCustomerAction, cancelAutoDebitAction, changePlanAction, reactivateAction, recordPaymentAction, startAutoDebitAction, suspendAction } from "../actions";
import { STATE_TONE } from "../tone";

export const dynamic = "force-dynamic";

const day = (d: Date): string => d.toISOString().slice(0, 10);
const SUB_LABEL = { CREATED: "Waiting for the customer to authorise", AUTHENTICATED: "Authorised, first charge pending", ACTIVE: "Active", PENDING: "Last charge failed, Razorpay is retrying", HALTED: "Stopped after failed charges", CANCELLED: "Cancelled" } as const;

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  await requireOwner();
  const { id } = await params;
  const c = await db.consultancy.findUnique({
    where: { id },
    include: {
      billingSubscription: true,
      billingPayments: { orderBy: [{ paidOn: "desc" }, { createdAt: "desc" }], take: 100 },
      users: { where: { role: "ADMIN" }, select: { name: true, email: true, active: true, lastLoginAt: true } },
      _count: { select: { users: true, clients: true } },
    },
  });
  if (!c) notFound();
  const logs = await db.auditLog.findMany({ where: { consultancyId: id, action: { startsWith: "owner." } }, orderBy: { at: "desc" }, take: 10 });
  const now = new Date();
  const pay = paymentStatus(c, now);
  const sub = c.billingSubscription;
  const ready = razorpayReady();
  const mine = c.users.some((u) => platformOwnerEmails().includes(u.email.toLowerCase()));
  const today = day(now);
  const cannotDelete = await deleteBlocker(db, id);
  const lastLogin = (await db.user.aggregate({ where: { consultancyId: id }, _max: { lastLoginAt: true } }))._max.lastLoginAt;

  return (
    <>
      <PageHeader back="/owner" eyebrow="Customer" title={c.name}>
        <Badge tone="blue">{PLAN_LABEL[c.plan]}</Badge>
        <Badge tone={c.status === "SUSPENDED" ? "red" : "green"}>{c.status === "SUSPENDED" ? "Paused" : "Active"}</Badge>
        <Badge tone={STATE_TONE[pay.state]}>{pay.label}{pay.state === "OVERDUE" && pay.daysLate > 0 ? ` ${pay.daysLate}d` : ""}</Badge>
        {c.isDemo && <Badge>Demo</Badge>}
      </PageHeader>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <h2 className="h-section mb-3">Account</h2>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <dt className="faint">Created</dt><dd>{fmtDate(c.createdAt)}</dd>
            <dt className="faint">Users</dt><dd>{c._count.users}</dd>
            <dt className="faint">Clients</dt><dd>{c._count.clients}</dd>
            <dt className="faint">Last sign-in</dt><dd>{lastLogin ? fmtDate(lastLogin) : "never"}</dd>
            <dt className="faint">Paid until</dt><dd>{fmtDate(c.paidUntil)}</dd>
            <dt className="faint">Billing email</dt><dd className="break-all">{c.billingEmail ?? "-"}</dd>
            {c.status === "SUSPENDED" && <><dt className="faint">Paused on</dt><dd>{fmtDate(c.pausedAt)}{c.pausedReason ? ` (${c.pausedReason})` : ""}</dd></>}
          </dl>
          <h3 className="h-section mb-2 mt-5 text-sm">Admins</h3>
          <ul className="grid gap-1 text-sm">
            {c.users.length === 0 ? <li className="dim">No admin has accepted the invitation yet.</li> : c.users.map((u) => <li key={u.email}>{u.name} <span className="faint break-all">· {u.email}{u.active ? "" : " · deactivated"}</span></li>)}
          </ul>
          {pay.state === "OVERDUE" && <p className="dim mt-4 text-xs">Customers are shown a payment notice from the first day past paid-until, and counted as overdue after {BILLING_GRACE_DAYS} days. They are never paused unless you do it here.</p>}
        </Card>

        <Card>
          <h2 className="h-section mb-3">Plan</h2>
          <ActionForm action={changePlanAction.bind(null, id)} submit="Change plan" className="grid gap-3">
            <Field label="Plan" hint={PLANS.map((p) => `${PLAN_LABEL[p]} ${formatRupees(PLAN_PRICE_PAISE[p])}`).join(" · ") + " a month, before GST"}>
              <select className="input" name="plan" defaultValue={c.plan}>{PLANS.map((p) => <option key={p} value={p}>{PLAN_LABEL[p]}</option>)}</select>
            </Field>
          </ActionForm>

          <h2 className="h-section mb-3 mt-6">{c.status === "SUSPENDED" ? "Paused" : "Pause this account"}</h2>
          {c.isDemo ? <p className="dim text-sm">The demo account cannot be paused.</p> : mine ? <p className="dim text-sm">This is your own account, so it cannot be paused.</p> : c.status === "SUSPENDED" ? (
            <ActionForm action={reactivateAction.bind(null, id)} submit="Switch back on">
              <p className="dim text-sm">Nobody here can sign in and its public links show an account-paused page. All data is kept.</p>
            </ActionForm>
          ) : (
            <ActionForm action={suspendAction.bind(null, id)} submit="Pause account" danger>
              <p className="dim text-sm">Nobody here can sign in or use the app or portal, and its public links show an account-paused page. Data is kept. You can switch it back on.</p>
              <Field label="Reason (only you see it)"><input className="input" name="reason" maxLength={300} /></Field>
            </ActionForm>
          )}

          <h2 className="h-section mb-3 mt-6">Delete this customer</h2>
          {cannotDelete ? <p className="dim text-sm">{cannotDelete}</p> : (
            <ActionForm action={deleteCustomerAction.bind(null, id)} submit="Delete customer for good" danger>
              <p className="dim text-sm">For a customer added by mistake that nobody has used. It removes the account and its pending invitation for good, and cannot be undone.</p>
              <Field label={`Type "${c.name}" to confirm`}><input className="input" name="confirmName" autoComplete="off" /></Field>
            </ActionForm>
          )}
        </Card>

        <Card>
          <h2 className="h-section mb-1">Auto-debit (Razorpay)</h2>
          <p className="dim mb-3 text-sm">UPI AutoPay or card mandate for {PLAN_LABEL[c.plan]} at {formatRupees(PLAN_PRICE_PAISE[c.plan])} a month. We never see or keep card or UPI details.</p>
          {!ready && <Notice tone="dim">Razorpay not set up. Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to the server settings. Recording payments by hand still works.</Notice>}
          {sub && (
            <div className="glass-flat mb-3 grid gap-1 p-3 text-sm">
              <div><Badge tone={sub.status === "ACTIVE" ? "green" : sub.status === "HALTED" || sub.status === "CANCELLED" ? "red" : "blue"}>{sub.status.toLowerCase()}</Badge> <span className="dim">{SUB_LABEL[sub.status]}</span></div>
              <div className="faint text-xs">{PLAN_LABEL[sub.plan]} · Razorpay {sub.razorpaySubscriptionId}{sub.currentPeriodEnd ? ` · period ends ${fmtDate(sub.currentPeriodEnd)}` : ""}</div>
              {sub.authUrl && sub.status === "CREATED" && (
                <div className="mt-2 grid gap-2">
                  <span>Send the customer this link to authorise the auto-debit:</span>
                  <input className="input" readOnly value={sub.authUrl} aria-label="Authorisation link" />
                  <div><CopyButton text={sub.authUrl} label="Copy link" /></div>
                </div>
              )}
            </div>
          )}
          {ready && (!sub || sub.status === "CANCELLED") && (
            <ActionForm action={startAutoDebitAction.bind(null, id)} submit="Set up auto-debit" />
          )}
          {sub && sub.status !== "CANCELLED" && (
            <ActionForm action={cancelAutoDebitAction.bind(null, id)} submit="Cancel auto-debit" danger />
          )}
        </Card>

        <Card>
          <h2 className="h-section mb-3">Record a payment</h2>
          <ActionForm action={recordPaymentAction.bind(null, id)} submit="Record payment" resetOnOk>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Amount (₹)"><input className="input" name="amount" inputMode="decimal" required /></Field>
              <Field label="Paid on"><input className="input" name="paidOn" type="date" defaultValue={today} max={today} required /></Field>
              <Field label="Method"><select className="input" name="method"><option value="UPI">UPI</option><option value="BANK">Bank transfer</option><option value="RAZORPAY">Razorpay</option></select></Field>
              <Field label="Reference"><input className="input" name="reference" maxLength={120} placeholder="UTR or transaction id" /></Field>
              <Field label="Period covered, from"><input className="input" name="periodFrom" type="date" defaultValue={today} required /></Field>
              <Field label="Period covered, to" hint="Paid-until moves to this date."><input className="input" name="periodTo" type="date" required /></Field>
            </div>
            <Field label="Note (optional)"><input className="input" name="note" maxLength={300} /></Field>
          </ActionForm>
        </Card>
      </div>

      <Card className="mt-5">
        <h2 className="h-section mb-3">Payments</h2>
        {c.billingPayments.length === 0 ? <p className="dim text-sm">Nothing recorded yet.</p> : (
          <div style={{ overflowX: "auto" }}>
            <table className="table">
              <thead><tr><th>Date</th><th>Amount</th><th>How</th><th>Reference</th><th>Period covered</th><th>Result</th></tr></thead>
              <tbody>
                {c.billingPayments.map((p) => (
                  <tr key={p.id}>
                    <td>{fmtDate(p.paidOn)}</td>
                    <td>{formatRupees(p.amountPaise)}</td>
                    <td>{p.auto ? "Auto-debit" : p.method === "BANK" ? "Bank transfer" : p.method === "UPI" ? "UPI" : "Razorpay"}</td>
                    <td className="break-all">{p.reference ?? "-"}{p.note ? <div className="faint text-xs">{p.note}</div> : null}</td>
                    <td>{p.periodFrom && p.periodTo ? `${fmtDate(p.periodFrom)} to ${fmtDate(p.periodTo)}` : "-"}</td>
                    <td><Badge tone={p.status === "PAID" ? "green" : "red"}>{p.status === "PAID" ? "Paid" : "Failed"}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {logs.length > 0 && (
        <Card className="mt-5">
          <h2 className="h-section mb-3">Your recent changes here</h2>
          <ul className="grid gap-1 text-sm">{logs.map((l) => <li key={l.id}><span className="faint">{fmtDate(l.at)}</span> {l.action.replace("owner.", "").replace(/_/g, " ")}</li>)}</ul>
        </Card>
      )}
    </>
  );
}
