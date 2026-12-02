"use client";
import { useActionState, useState } from "react";
import type { InviteFormState } from "@/app/app/team/actions";

type Action = (s: InviteFormState, f: FormData) => Promise<InviteFormState>;

/** Shows a freshly made invitation link, with a copy button. The link cannot be fetched again later. */
export function LinkBox({ link, email, emailed }: { link: string; email?: string; emailed?: { ok: boolean; message: string } }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="glass-flat grid gap-2 p-3 text-sm" role="status">
      <div>Invitation for <strong>{email}</strong>. Send them this link. It works once and expires in 7 days.</div>
      <div className="flex gap-2">
        <input className="input" readOnly value={link} aria-label="Invitation link" onFocus={(e) => e.currentTarget.select()} />
        <button
          type="button"
          className="btn btn-sm"
          onClick={async () => {
            try { await navigator.clipboard.writeText(link); setCopied(true); } catch { /* the box above can still be copied by hand */ }
          }}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <div className="faint text-xs" role={emailed && !emailed.ok ? "alert" : undefined}>{emailed ? `${emailed.message} ` : ""}The link is shown only now, so copy it if you need to share it another way.</div>
    </div>
  );
}

export function InviteForm({ action, clients, fixedClientId }: { action: Action; clients: { id: string; name: string }[]; fixedClientId?: string }) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const [role, setRole] = useState(fixedClientId ? "CLIENT_USER" : "CONSULTANT");
  return (
    <form action={formAction} className="grid gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <input className="input" name="name" placeholder="Name" required aria-label="Name" />
        <input className="input" name="email" type="email" placeholder="Email" required aria-label="Email" />
        {fixedClientId ? (
          <input type="hidden" name="role" value="CLIENT_USER" />
        ) : (
          <select className="input" name="role" value={role} onChange={(e) => setRole(e.target.value)} aria-label="Role">
            <option value="CONSULTANT">Consultant</option>
            <option value="ADMIN">Admin</option>
            <option value="CLIENT_USER">Client user</option>
          </select>
        )}
        {fixedClientId ? (
          <input type="hidden" name="clientId" value={fixedClientId} />
        ) : (
          role === "CLIENT_USER" && (
            <select className="input" name="clientId" required aria-label="Client company" defaultValue="">
              <option value="" disabled>Client company</option>
              {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          )
        )}
      </div>
      {state?.error && <p role="alert" className="badge b-red" style={{ textTransform: "none" }}>{state.error}</p>}
      {state?.link && <LinkBox link={state.link} email={state.email} emailed={state.emailed} />}
      <div><button className="btn btn-primary btn-sm" type="submit" disabled={pending}>{pending ? "Creating…" : "Create invitation link"}</button></div>
    </form>
  );
}

/** "New link" on a pending invitation: replaces the old link and shows the new one. */
export function ReissueButton({ action }: { action: () => Promise<InviteFormState> }) {
  const [state, formAction, pending] = useActionState(async () => action(), undefined);
  return (
    <form action={formAction} className="grid gap-2">
      <button className="btn btn-sm" type="submit" disabled={pending}>{pending ? "…" : "New link"}</button>
      {state?.error && <span role="alert" className="badge b-red" style={{ textTransform: "none" }}>{state.error}</span>}
      {state?.link && <LinkBox link={state.link} email={state.email} emailed={state.emailed} />}
    </form>
  );
}
