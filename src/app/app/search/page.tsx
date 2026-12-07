import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth/context";
import { MIN_QUERY, hitsText } from "@/lib/search/rules";
import { searchAll } from "@/lib/search/service";
import { Card, Empty, Notice, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Search" };

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const ctx = await requireStaff();
  const { q: raw } = await searchParams;
  const { query, groups } = await searchAll(db, ctx, raw ?? "");
  const total = groups.reduce((n, g) => n + g.hits.length, 0);

  return (
    <>
      <PageHeader eyebrow="Search" title={query.text ? `“${query.text}”` : "Search"} />
      <form action="/app/search" role="search" className="mb-5 flex max-w-2xl gap-2">
        <input className="input flex-1" name="q" defaultValue={query.text} placeholder="A client, candidate, employee, invoice number, task, or a phone number" maxLength={80} autoFocus={!query.text} aria-label="Search" />
        <button className="btn btn-primary" type="submit">Search</button>
      </form>
      {!query.ok ? (
        <div className="max-w-2xl">
          <Notice>Type at least {MIN_QUERY} characters. A phone number finds the person however it was written: with or without +91, spaces or dashes. Only clients assigned to you are searched.</Notice>
          <Card className="mt-4"><h2 className="h-section mb-2">Keyboard shortcuts</h2>
            <ul className="grid gap-1 text-sm"><li><kbd>/</kbd> jump to the search box</li><li><kbd>N</kbd> then <kbd>T</kbd> new task · <kbd>N</kbd> then <kbd>I</kbd> new invoice · <kbd>N</kbd> then <kbd>C</kbd> new client</li><li><kbd>Esc</kbd> leave the search box</li></ul>
          </Card>
        </div>
      ) : total === 0 ? (
        <Empty title="Nothing found" hint="Check the spelling, try fewer letters, or for a phone number the last few digits. Only records of clients assigned to you are searched, and modules that are switched off are left out." />
      ) : (
        <div className="grid max-w-3xl gap-4">
          {groups.map((g) => (
            <Card key={g.key}>
              <h2 className="h-section mb-2">{g.label} <span className="faint text-sm font-normal">· {g.more ? `${g.hits.length}+` : hitsText(g.hits.length)}</span></h2>
              <ul className="grid gap-2">
                {g.hits.map((h) => (
                  <li key={h.id}><Link className="font-medium hover:underline" href={h.href}>{h.title}</Link><div className="faint text-xs">{h.sub}</div></li>
                ))}
              </ul>
              {g.more && <p className="faint mt-2 text-xs">More than {g.hits.length}: type more to narrow it down.</p>}
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
