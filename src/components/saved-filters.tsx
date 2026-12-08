import Link from "next/link";
import { db } from "@/lib/db";
import type { Ctx } from "@/lib/auth/context";
import { savedFilters } from "@/lib/search/service";
import { cleanFilterQuery, savedHref, type SavedScope } from "@/lib/search/rules";
import { deleteFilterAction, saveFilterAction } from "@/app/app/search/actions";
import { ActionForm } from "./action-form";

/** Saved views of a list (T26.4): one click to return to a set of filters, and a small form to keep the current ones under a name. */
export async function SavedFilters({ ctx, scope, current }: { ctx: Ctx; scope: SavedScope; current: Record<string, string | undefined> }) {
  const saved = await savedFilters(db, ctx, scope);
  const query = cleanFilterQuery(new URLSearchParams(Object.entries(current).filter((e): e is [string, string] => !!e[1])).toString());
  if (saved.length === 0 && !query) return null;
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
      {saved.length > 0 && <span className="dim">Saved views:</span>}
      {saved.map((s) => (
        <span key={s.id} className="glass-flat inline-flex items-center gap-1 px-2 py-1">
          <Link className={`hover:underline ${s.query === query ? "font-semibold" : ""}`} href={savedHref(scope, s.query)}>{s.name}</Link>
          <form action={deleteFilterAction.bind(null, scope, s.id)}><button className="faint px-1" type="submit" aria-label={`Remove the saved view ${s.name}`} title="Remove this view">×</button></form>
        </span>
      ))}
      {query && !saved.some((s) => s.query === query) && (
        <details>
          <summary className="cursor-pointer underline">Save these filters</summary>
          <div className="mt-2"><ActionForm action={saveFilterAction.bind(null, scope)} submit="Save view" small className="flex flex-wrap items-end gap-2"><input type="hidden" name="query" value={query} /><input className="input" name="name" placeholder="Name, like Acme overdue" required maxLength={40} aria-label="Name for this view" /></ActionForm></div>
        </details>
      )}
    </div>
  );
}
