"use client";
import { useActionState } from "react";
import Link from "next/link";
import type { ForgotState } from "@/app/actions-reset";

export function ForgotForm({ action }: { action: (s: ForgotState, f: FormData) => Promise<ForgotState> }) {
  const [state, formAction, pending] = useActionState(action, undefined);
  if (state?.sent) {
    return (
      <div className="grid gap-4" role="status">
        <p className="glass-flat px-4 py-3 text-sm">If <strong>{state.email}</strong> has an account, we have emailed a link to choose a new password. It works for an hour. Check your spam folder if it does not arrive in a few minutes.</p>
        <Link href="/login" className="btn">Back to sign in</Link>
      </div>
    );
  }
  return (
    <form action={formAction} className="grid gap-4">
      <label className="field">
        <span>Email</span>
        <input className="input" name="email" type="email" autoComplete="email" placeholder="you@consultancy.in" defaultValue={state?.email} required />
      </label>
      {state?.error && <p role="alert" className="badge b-red" style={{ borderRadius: 12, padding: ".6rem .8rem", fontSize: ".85rem" }}>{state.error}</p>}
      <button className="btn btn-primary" type="submit" disabled={pending}>{pending ? "One moment…" : "Email me a reset link"}</button>
      <p className="dim text-center text-sm"><Link href="/login" className="accent font-semibold">Back to sign in</Link></p>
    </form>
  );
}
