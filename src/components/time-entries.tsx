import type { Ctx } from "@/lib/auth/context";
import { canChangeEntry, formatMinutes } from "@/lib/timetrack/rules";
import { istDateKey } from "@/lib/time";
import { deleteEntryAction, editEntryAction } from "@/app/app/time/actions";
import { ActionForm } from "./action-form";
import { Badge, Field } from "./ui";

export interface EntryView {
  id: string; userId: string; userName: string; startedAt: Date; endedAt: Date | null; minutes: number; billable: boolean; note: string | null;
  source: string; editReason: string | null; editedAt: Date | null; invoiceId: string | null; taskTitle?: string; clientName?: string;
}

const dayText = (d: Date) => d.toLocaleDateString("en-IN", { weekday: "short", day: "2-digit", month: "short", timeZone: "Asia/Kolkata" });

/** A list of time entries with, for the ones this person may change, an edit form (reason required) and a remove form. */
export function TimeEntries({ ctx, entries, showTask = false, empty = "No time recorded yet." }: { ctx: Ctx; entries: EntryView[]; showTask?: boolean; empty?: string }) {
  if (entries.length === 0) return <p className="dim text-sm">{empty}</p>;
  return (
    <ul className="grid gap-2">
      {entries.map((e) => {
        const running = !e.endedAt;
        const mine = canChangeEntry(ctx.role, e.userId, ctx.userId);
        return (
          <li key={e.id} className="glass-flat p-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <strong>{running ? "Running" : formatMinutes(e.minutes)}</strong>
              <span className="dim">{dayText(e.startedAt)} · {e.userName}</span>
              {showTask && <span>{e.taskTitle}<span className="faint"> · {e.clientName}</span></span>}
              <Badge tone={e.billable ? "green" : "dim"}>{e.billable ? "Billable" : "Not billable"}</Badge>
              {e.source === "MANUAL" && <Badge tone="dim">Typed in</Badge>}
              {e.editedAt && <Badge tone="blue">Edited</Badge>}
              {e.invoiceId && <Badge tone="blue">On an invoice</Badge>}
            </div>
            {e.note && <p className="dim mt-1">{e.note}</p>}
            {e.editReason && <p className="faint mt-1 text-xs">Changed: {e.editReason}</p>}
            {mine && !running && !e.invoiceId && (
              <details className="mt-2">
                <summary className="faint cursor-pointer text-xs">Edit or remove</summary>
                <div className="mt-2 grid gap-3 sm:grid-cols-2">
                  <ActionForm action={editEntryAction.bind(null, e.id)} submit="Save changes">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="Time" hint="1h 30m, 1:30 or 1.5"><input className="input" name="duration" required defaultValue={formatMinutes(e.minutes)} /></Field>
                      <Field label="Day"><input className="input" type="date" name="day" defaultValue={istDateKey(e.startedAt)} /></Field>
                      <div className="sm:col-span-2"><Field label="Note"><input className="input" name="note" maxLength={300} defaultValue={e.note ?? ""} /></Field></div>
                      <div className="sm:col-span-2"><Field label="Why is it being changed?" hint="Kept with the entry"><input className="input" name="reason" required maxLength={200} /></Field></div>
                      <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="billable" defaultChecked={e.billable} /> Billable</label>
                    </div>
                  </ActionForm>
                  <ActionForm action={deleteEntryAction.bind(null, e.id)} submit="Remove this time" danger>
                    <Field label="Why remove it?"><input className="input" name="reason" required maxLength={200} /></Field>
                  </ActionForm>
                </div>
              </details>
            )}
            {e.invoiceId && <p className="faint mt-1 text-xs">Billed time is locked.</p>}
          </li>
        );
      })}
    </ul>
  );
}
