import Link from "next/link";
import { ActionForm, type FormState } from "@/components/action-form";
import { Badge, Field, fmtDate } from "@/components/ui";
import { ackSummary } from "@/lib/hr/policy";

type ServerAction = (state: FormState, form: FormData) => Promise<FormState>;

export interface IssueLite { id: string; createdAt: Date; expiresAt: Date; closedAt: Date | null; acks: Array<{ acknowledgedAt: Date | null; openedAt: Date | null; sentAt: Date | null }> }

/** "Send to employees" form and the list of earlier sends for one version. Shared by the policy and handbook pages. */
export function SendForAck({ action, reviewed, issues, canManage, noun }: { action: ServerAction; reviewed: boolean; issues: IssueLite[]; canManage: boolean; noun: string }) {
  return (
    <>
      {issues.length > 0 && (
        <ul className="mb-4 grid gap-2">
          {issues.map((i) => {
            const s = ackSummary(i.acks);
            const state = i.closedAt ? "closed" : i.expiresAt < new Date() ? "expired" : "open";
            return (
              <li key={i.id} className="glass-flat flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                <span>Sent {fmtDate(i.createdAt)} · links {state === "open" ? `work until ${fmtDate(i.expiresAt)}` : state}</span>
                <span className="flex items-center gap-3"><Badge tone={s.done === s.total ? "green" : "blue"}>{s.done} of {s.total} acknowledged</Badge><Link className="underline" href={`/app/policies/issues/${i.id}`}>Who has and has not</Link></span>
              </li>
            );
          })}
        </ul>
      )}
      {canManage && (
        <ActionForm action={action} submit={`Send this ${noun} to employees`} className="grid gap-3">
          <p className="dim text-sm">Each person working at the client gets their own private link by WhatsApp and email. They read it and confirm; you see who has and has not.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Links work for"><select className="input" name="days" defaultValue="30"><option value="14">14 days</option><option value="30">30 days</option><option value="60">60 days</option><option value="90">90 days</option></select></Field>
            <Field label="A short note (optional)"><input className="input" name="note" maxLength={300} /></Field>
          </div>
          {!reviewed && (
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="allowDraft" className="mt-1" /> <span><strong>This wording has not been checked by a lawyer.</strong> Tick to send it anyway.</span></label>
          )}
        </ActionForm>
      )}
    </>
  );
}
