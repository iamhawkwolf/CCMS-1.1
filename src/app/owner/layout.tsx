import type { Metadata } from "next";
import Link from "next/link";
import { Logo, Wordmark } from "@/components/topnav";
import { requireOwner } from "@/lib/owner/guard";
import { signOut } from "../actions-auth";

export const metadata: Metadata = { title: "Owner", robots: { index: false, follow: false } };

// The owner console: a separate area, not part of /app. Each page and action checks the owner list again; this layout alone is not relied on.
export default async function OwnerLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireOwner();
  return (
    <div className="frame">
      <header className="topbar">
        <Link href="/owner" className="flex items-center gap-3" aria-label="Owner console home">
          <Logo />
          <span className="leading-tight">
            <Wordmark className="block text-[.95rem]" />
            <span className="faint block text-[.7rem]">Owner console</span>
          </span>
        </Link>
        <div className="topbar-actions flex items-center gap-2">
          <Link href="/app" className="btn btn-sm">Back to my account</Link>
          <span className="faint hidden text-xs sm:inline">{ctx.email}</span>
          <form action={signOut}><button className="btn btn-sm" type="submit">Sign out</button></form>
        </div>
      </header>
      <main className="min-w-0">{children}</main>
    </div>
  );
}
