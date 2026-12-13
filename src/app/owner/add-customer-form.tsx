"use client";
import { useActionState } from "react";
import { LinkBox } from "@/components/invite-form";
import { Field } from "@/components/ui";
import type { AddCustomerState } from "./actions";

const PLANS = [["STARTER", "Starter"], ["GROWTH", "Growth"], ["PRO", "Pro"]] as const;

export function AddCustomerForm({ action }: { action: (s: AddCustomerState, f: FormData) => Promise<AddCustomerState> }) {
  const [state, formAction, pending] = useActionState(action, undefined);
  return (
    <form action={formAction} className="grid gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Consultancy name"><input className="input" name="name" required /></Field>
        <Field label="Plan"><select className="input" name="plan" defaultValue="STARTER">{PLANS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
        <Field label="First admin's name"><input className="input" name="adminName" required /></Field>
        <Field label="First admin's email"><input className="input" name="adminEmail" type="email" required /></Field>
        <Field label="Billing email (optional)" hint="Where Razorpay sends receipts for the auto-debit."><input className="input" name="billingEmail" type="email" /></Field>
      </div>
      {state?.error && <p role="alert" className="badge b-red" style={{ textTransform: "none" }}>{state.error}</p>}
      {state?.emailed && <p role="status" className={`badge ${state.emailed.ok ? "b-green" : "b-red"}`} style={{ textTransform: "none", whiteSpace: "pre-line" }}>{state.emailed.ok ? `Invitation emailed to ${state.email}.` : `${state.emailed.message} Send the link below yourself.`}</p>}
      {state?.link && <LinkBox link={state.link} email={state.email} />}
      <div><button className="btn btn-sm btn-primary" type="submit" disabled={pending}>{pending ? "Working…" : "Add customer"}</button></div>
    </form>
  );
}
