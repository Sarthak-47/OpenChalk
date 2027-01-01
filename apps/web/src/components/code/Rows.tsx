import type { SqlValue } from "@/lib/code/sql";

const round = (v: number) => (Number.isInteger(v) ? String(v) : String(Number(v.toPrecision(8))));

/** A table of data. Each row can say why it stands out: gone, in a group, not wanted, or missed. */
export function Rows({ name, cols, rows, n = rows.length, keep, groups, marks, mark }: {
  name?: string;
  cols: string[];
  rows: SqlValue[][];
  n?: number;
  keep?: boolean[];
  groups?: number[];
  marks?: boolean[];
  /** What a marked row is, for those who cannot see its colour. */
  mark?: string;
}) {
  const numeric = cols.map((_, i) => rows.some((r) => typeof r[i] === "number") && rows.every((r) => r[i] === null || typeof r[i] === "number"));
  // The groups by turns, so that the same two colours tell any number of them apart.
  const turn = new Map([...new Set(groups)].map((g, i) => [g, i % 2]));
  return (
    <div className="table-view" tabIndex={0} role="region" aria-label={name ?? "Rows"}>
      <table>
        {name && <caption>{name}</caption>}
        <thead><tr>{cols.map((c, i) => <th key={i} scope="col" className={numeric[i] ? "num" : ""}>{c}</th>)}</tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className={[keep && (keep[i] ? "row-stays" : "row-gone"), groups && `group-${turn.get(groups[i])}`, groups && i > 0 && groups[i] !== groups[i - 1] && "group-new", marks?.[i] && "row-off"].filter(Boolean).join(" ") || undefined}>
              {r.map((v, j) => (
                <td key={j} className={numeric[j] ? "num" : ""}>
                  {v === null ? <i>NULL</i> : typeof v === "number" ? round(v) : v}
                  {j === 0 && marks?.[i] && <span className="sr-only">, {mark}</span>}
                  {j === 0 && keep && !keep[i] && <span className="sr-only">, goes</span>}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p className="no-rows">No rows</p>}
      {n > rows.length && <p className="no-rows">and {n - rows.length} more</p>}
    </div>
  );
}
