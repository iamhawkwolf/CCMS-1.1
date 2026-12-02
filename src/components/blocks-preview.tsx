import type { Block, Run } from "@/lib/docs/blocks";

const Runs = ({ runs }: { runs: Run[] }) => <>{runs.map((r, i) => (r.bold ? <strong key={i}>{r.text}</strong> : <span key={i}>{r.text}</span>))}</>;

/** A rough on-screen picture of a letter, for the editor. The real layout is the PDF. */
export function BlocksPreview({ blocks }: { blocks: Block[] }) {
  return (
    <div className="grid gap-2 text-sm leading-relaxed" style={{ whiteSpace: "pre-line" }}>
      {blocks.map((b, i) => {
        switch (b.type) {
          case "heading": return <div key={i} className={b.level === 1 ? "mt-2 text-base font-bold" : "mt-1 font-bold"}><Runs runs={b.runs} /></div>;
          case "para": return <p key={i} style={{ textAlign: b.align }}><Runs runs={b.runs} /></p>;
          case "item": return <p key={i} className="pl-5" style={{ textIndent: "-1rem" }}><span className="inline-block w-4">{b.marker}</span><Runs runs={b.runs} /></p>;
          case "rule": return <hr key={i} style={{ borderColor: "var(--line-strong)" }} />;
          case "pagebreak": return <div key={i} className="faint border-t border-dashed py-1 text-center text-xs" style={{ borderColor: "var(--line-strong)" }}>new page</div>;
          case "signature": return <div key={i} className="faint mt-2 border-l-2 pl-3 text-xs" style={{ borderColor: "var(--line-strong)" }}>Signature block: your signature image, name and designation</div>;
          case "table":
            return (
              <table key={i} className="table" style={{ whiteSpace: "normal" }}>
                {b.header && <thead><tr>{b.header.map((c, k) => <th key={k}><Runs runs={c} /></th>)}</tr></thead>}
                <tbody>{b.rows.map((r, k) => <tr key={k}>{r.map((c, j) => <td key={j}><Runs runs={c} /></td>)}</tr>)}</tbody>
              </table>
            );
        }
      })}
    </div>
  );
}
