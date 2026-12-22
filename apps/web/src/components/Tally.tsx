/** Chalk tally marks, in fives. Bright marks count; dim ones are still to go. */
export function Tally({ done, total, label }: { done: number; total: number; label: string }) {
  const groups = Array.from({ length: Math.ceil(total / 5) }, (_, g) => Math.min(5, total - g * 5));
  return (
    <span className="tally" role="img" aria-label={label}>
      {groups.map((n, g) => (
        <svg key={g} width={n === 5 ? 52 : n * 11} height="28" viewBox={`-4 0 ${n === 5 ? 52 : n * 11} 28`} aria-hidden="true">
          {Array.from({ length: n }, (_, i) => (
            <path key={i} className={g * 5 + i < done ? "" : "dim"} d={i === 4 ? "M-2 23L40 5" : `M${i * 11 + (i % 2)} 3L${i * 11 - 1} 26`} />
          ))}
        </svg>
      ))}
    </span>
  );
}
