import type { Metadata } from "next";
import { readUnsubToken } from "@/lib/notifications/optout";
import { unsubscribeAction } from "./actions";

export const metadata: Metadata = { title: "Stop these emails", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

// Opened from the link at the foot of an email. Nothing changes until the button is pressed, so mail scanners that open links do no harm.
export default async function Unsubscribe({ searchParams }: { searchParams: Promise<{ t?: string; done?: string }> }) {
  const { t = "", done } = await searchParams;
  const email = readUnsubToken(t);
  return (
    <main className="mx-auto my-12 max-w-md p-4">
      <div className="glass p-8">
        {done ? (
          <><h1 className="h-display mb-2">You are unsubscribed</h1><p className="dim text-sm">We will not send notification emails to this address again. Invoices and documents you ask for may still reach you.</p></>
        ) : email ? (
          <form action={unsubscribeAction}>
            <h1 className="h-display mb-2">Stop these emails?</h1>
            <p className="dim mb-4 text-sm">We will stop sending reminder and update emails to <strong>{email}</strong>.</p>
            <input type="hidden" name="t" value={t} />
            <button className="btn btn-primary" type="submit">Unsubscribe</button>
          </form>
        ) : (
          <><h1 className="h-display mb-2">This link is not valid</h1><p className="dim text-sm">It may have been copied incompletely. Use the link in the most recent email.</p></>
        )}
      </div>
    </main>
  );
}
