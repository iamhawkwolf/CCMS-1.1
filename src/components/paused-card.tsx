import { PAUSED_TEXT, PAUSED_TITLE } from "@/lib/owner/paused";

/** What a paused consultancy's public pages and its own people see instead of the page. */
export function PausedCard({ own = false }: { own?: boolean }) {
  return (
    <main className="mx-auto my-16 max-w-md p-4">
      <div className="glass p-8 text-center" role="status">
        <p className="eyebrow">Paused</p>
        <h1 className="h-display mt-1">{PAUSED_TITLE}</h1>
        <p className="dim mt-3 text-sm">{own ? "Your Banyanroot account has been paused, so sign-in and your links are switched off for now. Nothing has been deleted. Please contact Banyanroot to switch it back on." : PAUSED_TEXT}</p>
      </div>
    </main>
  );
}
