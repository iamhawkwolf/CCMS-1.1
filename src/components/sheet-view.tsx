import type { Sheet } from "@/lib/sheet/sheet";
import { Badge } from "@/components/ui";

/**
 * A candidate's profile sheet, exactly as the client sees it. Used on the shared link, in the portal and in the consultant's
 * review step, so what is reviewed is what is shown. `watermark` tiles the consultancy's name faintly across it.
 */
export function SheetView({ sheet, watermark, stage }: { sheet: Sheet; watermark?: string | null; stage?: React.ReactNode }) {
  const tile = watermark ? Array.from({ length: 12 }, (_, i) => <span key={i}>{watermark}</span>) : null;
  return (
    <article className="glass-flat relative overflow-hidden p-5" style={{ userSelect: watermark ? "none" : undefined }}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="h-section">{sheet.name}{sheet.blind && <span className="faint ml-2 text-xs font-normal">Blind profile</span>}</h3>
        {stage}
      </div>
      {sheet.facts.length > 0 && (
        <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          {sheet.facts.map((f) => <div key={f.label} className="flex justify-between gap-3"><dt className="faint">{f.label}</dt><dd className="text-right">{f.value}</dd></div>)}
        </dl>
      )}
      {sheet.pitch && <p className="mt-4 whitespace-pre-line text-sm">{sheet.pitch}</p>}
      {sheet.reasonForChange && <p className="dim mt-2 text-sm"><span className="faint">Reason for change: </span>{sheet.reasonForChange}</p>}
      {sheet.skills.length > 0 && <div className="mt-4 flex flex-wrap gap-1.5">{sheet.skills.map((s) => <Badge key={s}>{s}</Badge>)}</div>}
      {sheet.education.length > 0 && <div className="mt-4"><div className="faint text-xs">Education</div><ul className="text-sm">{sheet.education.map((e) => <li key={e}>{e}</li>)}</ul></div>}
      {sheet.employers.length > 0 && <div className="mt-3"><div className="faint text-xs">Earlier employers</div><p className="text-sm">{sheet.employers.join(", ")}</p></div>}
      {tile && (
        <div aria-hidden className="pointer-events-none absolute inset-0 grid -rotate-[24deg] scale-150 grid-cols-3 content-around gap-x-6 gap-y-10 overflow-hidden text-center text-xs font-bold" style={{ color: "var(--ink)", opacity: 0.08 }}>
          {tile}
        </div>
      )}
    </article>
  );
}
