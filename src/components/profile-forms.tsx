"use client";
import { useActionState } from "react";
import type { PasswordFormState, ProfileFormState } from "@/app/app/profile/actions";

export function ProfileForm({ action, initial, email }: { action: (s: ProfileFormState, f: FormData) => Promise<ProfileFormState>; initial: { name: string; phone: string }; email: string }) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const v = state?.values ?? initial;
  return (
    <form action={formAction} className="grid gap-4 sm:grid-cols-2" key={state?.saved ? "saved" : "edit"}>
      <label className="field"><span>Name</span><input className="input" name="name" defaultValue={v.name} required autoComplete="name" /></label>
      <label className="field"><span>Email</span><input className="input" value={email} readOnly aria-describedby="email-note" /><span id="email-note" className="faint text-xs font-normal">This is your sign-in. To change it, ask an admin.</span></label>
      <label className="field sm:col-span-2"><span>Mobile / WhatsApp number</span><input className="input" name="phone" defaultValue={v.phone} inputMode="tel" autoComplete="tel" placeholder="98765 43210" /><span className="faint text-xs font-normal">Deadline alerts go to this number on WhatsApp. Leave blank to turn that off.</span></label>
      {state?.error && <p role="alert" className="badge b-red sm:col-span-2" style={{ textTransform: "none" }}>{state.error}</p>}
      <div className="flex items-center gap-3 sm:col-span-2">
        <button className="btn btn-primary" type="submit" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
        {state?.saved && <span role="status" className="badge b-green" style={{ textTransform: "none" }}>Saved</span>}
      </div>
    </form>
  );
}

export function PasswordForm({ action, disabledReason }: { action: (s: PasswordFormState, f: FormData) => Promise<PasswordFormState>; disabledReason?: string }) {
  const [state, formAction, pending] = useActionState(action, undefined);
  if (disabledReason) return <p className="dim text-sm">{disabledReason}</p>;
  return (
    <form action={formAction} className="grid gap-3" key={state?.saved ? "saved" : "edit"}>
      <label className="field"><span>Current password</span><input className="input" name="current" type="password" autoComplete="current-password" required /></label>
      <label className="field"><span>New password</span><input className="input" name="next" type="password" autoComplete="new-password" minLength={8} required /><span className="faint text-xs font-normal">At least 8 characters</span></label>
      <label className="field"><span>New password again</span><input className="input" name="again" type="password" autoComplete="new-password" minLength={8} required /></label>
      {state?.error && <p role="alert" className="badge b-red" style={{ textTransform: "none" }}>{state.error}</p>}
      {state?.saved && <p role="status" className="badge b-green" style={{ textTransform: "none" }}>Password changed</p>}
      <div><button className="btn btn-primary btn-sm" type="submit" disabled={pending}>{pending ? "Changing…" : "Change password"}</button></div>
    </form>
  );
}
