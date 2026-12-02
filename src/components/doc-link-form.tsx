"use client";
import { useActionState, useState } from "react";
import type { LinkFormState } from "@/app/app/documents/actions";

export function DocLinkForm({ action }: { action: (s: LinkFormState, f: FormData) => Promise<LinkFormState> }) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const [copied, setCopied] = useState(false);
  return (
    <form action={formAction} className="grid gap-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="field"><span>Link works for</span>
          <select className="input" name="days" defaultValue="7"><option value="1">1 day</option><option value="7">7 days</option><option value="30">30 days</option></select>
        </label>
        <button className="btn btn-sm" type="submit" disabled={pending}>{pending ? "Making…" : "Make a link"}</button>
      </div>
      {state?.error && <p role="alert" className="badge b-red" style={{ textTransform: "none" }}>{state.error}</p>}
      {state?.link && (
        <div className="glass-flat grid gap-2 p-3 text-sm" role="status">
          <div>Anyone with this link can open the letter until <strong>{new Date(state.expiresOn!).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}</strong>. It is shown only now.</div>
          <div className="flex gap-2">
            <input className="input" readOnly value={state.link} aria-label="Link" onFocus={(e) => e.currentTarget.select()} />
            <button type="button" className="btn btn-sm" onClick={async () => { try { await navigator.clipboard.writeText(state.link!); setCopied(true); } catch { /* the box can be copied by hand */ } }}>{copied ? "Copied" : "Copy"}</button>
          </div>
        </div>
      )}
    </form>
  );
}
