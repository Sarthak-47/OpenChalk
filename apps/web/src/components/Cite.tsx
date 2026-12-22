import type { Citation } from "@/lib/rag";

/** Source chip. Hover to see the quote; amber when the quote was not found in the source. */
export function Cite({ c }: { c: Citation | null | undefined }) {
  if (!c) return <span className="cite weak" title="No source given">no source</span>;
  return (
    <span className={`cite${c.verified ? "" : " weak"}`} tabIndex={0}>
      <span className="where">{c.source}, {c.locator}</span>
      <span className="pop">
        {c.quote ? <>“{c.quote}”</> : "No quote given."}
        <br />
        <em>{c.verified ? "Quote found in your source." : "Weak support: this quote was not found word for word in the source. Double-check."}</em>
      </span>
    </span>
  );
}
