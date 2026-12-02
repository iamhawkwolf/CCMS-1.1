import Link from "next/link";
import type { SetupStep } from "@/lib/account/setup";
import { StatusChip } from "@/components/ui";

/** The steps of the first-run checklist: done ones are ticked, open ones link to where you do them. */
export function SetupChecklist({ steps }: { steps: SetupStep[] }) {
  return (
    <ol className="mt-3 grid gap-2">
      {steps.map((s) => (
        <li key={s.key} className="flex items-start gap-3 text-sm">
          <span className="mt-0.5"><StatusChip tone={s.done ? "green" : "dim"} /></span>
          <span className="grid">
            {s.done ? <span className="dim line-through decoration-1">{s.label}</span> : <Link href={s.href} className="font-semibold">{s.label}</Link>}
            {!s.done && <span className="faint text-xs">{s.hint}</span>}
            <span className="sr-only">{s.done ? "Done" : "Not done"}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
