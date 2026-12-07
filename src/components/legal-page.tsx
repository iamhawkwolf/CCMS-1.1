import Link from "next/link";
import type { ReactNode } from "react";

/** Shared frame for the privacy policy and terms pages. */
export function LegalPage({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return (
    <main className="mx-auto my-10 max-w-3xl p-4">
      <article className="glass p-8">
        <p className="eyebrow">Banyanroot</p>
        <h1 className="h-display mb-1">{title}</h1>
        <p className="faint mb-6 text-sm">Last updated {updated}</p>
        <div className="grid gap-4 text-sm leading-relaxed">{children}</div>
        <p className="faint mt-8 text-xs"><Link href="/privacy" className="underline">Privacy policy</Link> · <Link href="/terms" className="underline">Terms of use</Link></p>
      </article>
    </main>
  );
}
