import type { CSSProperties } from "react";

/** How much of something is done: a bar, and the numbers beside it. */
export function Meter({ done, total, label }: { done: number; total: number; label: string }) {
  return (
    <span className="meter" role="img" aria-label={label}>
      <i style={{ "--part": `${(100 * done) / Math.max(1, total)}%` } as CSSProperties} /> {done}/{total}
    </span>
  );
}
