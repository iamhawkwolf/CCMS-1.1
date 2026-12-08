import { db } from "@/lib/db";
import type { Ctx } from "@/lib/auth/context";
import { describeAction } from "@/lib/search/rules";
import { activityFor } from "@/lib/search/service";
import { Card } from "./ui";

const when = (d: Date) => d.toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });

/** What has happened to a record, newest first (T26.5), from the audit trail. Put it on a page that has already loaded the record through the client scope. */
export async function ActivityTimeline({ ctx, entity, id, title = "Activity" }: { ctx: Ctx; entity: string; id: string; title?: string }) {
  const items = await activityFor(db, ctx, entity, id);
  return (
    <Card>
      <h2 className="h-section mb-3">{title}</h2>
      {items.length === 0 ? <p className="dim text-sm">Nothing recorded yet.</p> : (
        <ol className="grid gap-2 text-sm">
          {items.map((a) => (
            <li key={a.id} className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span>{describeAction(a.action, a.meta)}<span className="faint"> · {a.who}</span></span>
              <span className="faint text-xs">{when(a.at)}</span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
