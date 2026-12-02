import type { Metadata } from "next";
import Link from "next/link";
import { requireCan } from "@/lib/auth/context";
import { loadDuplicateCards } from "@/lib/services/candidate";
import { Badge, Card, Empty, ErrorLine, PageHeader, fmtDate } from "@/components/ui";
import { mergeRecords } from "../actions";

export const metadata: Metadata = { title: "Possible duplicates" };

export default async function Duplicates({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const ctx = await requireCan("candidates.manage");
  const { error } = await searchParams;
  const groups = await loadDuplicateCards(ctx);
  return (
    <>
      <PageHeader eyebrow="Candidates" title="Possible duplicates" back="/app/candidates" />
      {error && <ErrorLine>{error}</ErrorLine>}
      <p className="dim mb-4 max-w-2xl text-sm">People who appear more than once: the same phone number, the same email, or the same name at the same company. Keep the record you want and fold the other into it. Histories, notes and tags are combined, and a do-not-submit flag is never lost.</p>
      {groups.length === 0 ? <Empty title="No duplicates found" hint="Everyone in the pool has a distinct phone, email and name." /> : (
        <div className="grid gap-4">
          {groups.map((g) => (
            <Card key={g.members.map((m) => m.id).join("-")}>
              <div className="mb-3 flex flex-wrap items-center gap-2"><Badge tone="blue">{g.members.length} records</Badge>{g.reasons.map((r) => <Badge key={r}>{r}</Badge>)}</div>
              <ul className="grid gap-3">
                {g.members.map((m) => (
                  <li key={m.id} className="glass-flat flex flex-wrap items-center justify-between gap-3 p-3">
                    <div className="min-w-0">
                      <Link href={`/app/candidates/${m.id}`} className="font-semibold hover:underline">{m.name}</Link>
                      <div className="faint text-xs">{[m.phone, m.email, m.currentCompany, m.location].filter(Boolean).join(" · ") || "No contact details"}</div>
                      <div className="faint text-xs">{m.profiles} submission{m.profiles === 1 ? "" : "s"} · added {fmtDate(m.createdAt)}</div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {g.members.filter((o) => o.id !== m.id).map((o) => (
                        <form key={o.id} action={mergeRecords.bind(null, m.id, o.id)}>
                          <button className="btn btn-sm" type="submit" title={`Keep ${m.name} and fold ${o.name} into it`}>Keep this, merge {g.members.length > 2 ? o.name : "the other"} in</button>
                        </form>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
