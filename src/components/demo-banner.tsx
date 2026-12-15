import Link from "next/link";
import { resetDemoData } from "@/app/actions-demo";
import { PendingButton } from "@/components/loading";
import { TourButton } from "@/components/tour";

/** Shown on every page of the demo consultancy. Admins can throw the data away and start again. */
export function DemoBanner({ canReset }: { canReset: boolean }) {
  return (
    <div role="note" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-4 py-2 text-sm" style={{ background: "var(--blue-pale)", borderColor: "var(--line-strong)" }}>
      <span><strong>Demo account.</strong> Sample data only. No WhatsApp or email is ever sent from here.</span>
      <div className="flex flex-wrap items-center gap-2">
        <TourButton />
        <Link href="/demologin/choose" className="btn btn-sm">Switch user</Link>
        {canReset && (
          <form action={resetDemoData}>
            <PendingButton className="btn btn-sm" pendingText="Resetting..." overlay="Rebuilding the demo data" overlayHint="This can take up to a minute. Please keep this page open.">Reset demo data</PendingButton>
          </form>
        )}
      </div>
    </div>
  );
}
