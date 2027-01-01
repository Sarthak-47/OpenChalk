import type { Figure as Fig } from "@/lib/drills/types";

/** The pictures of the numericals. Lines and letters take the colour of what they stand on. */
export function Figure({ figure }: { figure: Fig }) {
  if (figure.kind === "timeline") return <Timeline bars={figure.bars} />;
  return figure.kind === "path" ? <Path stops={figure.stops} max={figure.max} /> : <Graph {...figure} />;
}

/** Who has the processor, and from when to when. */
function Timeline({ bars }: { bars: { who: string; from: number; to: number }[] }) {
  const start = bars[0].from, end = bars.at(-1)!.to, W = 640, x = (t: number) => 12 + ((t - start) / (end - start)) * (W - 24);
  const names = [...new Set(bars.map((b) => b.who))];
  const ticks = [...new Set(bars.flatMap((b) => [b.from, b.to]))];
  // Two numbers that would touch: the second goes one line down.
  let free = -99, low = false;
  const rows = ticks.map((t) => {
    low = x(t) - free < 20 && !low;
    free = x(t);
    return low;
  });
  return (
    <div className="dg-box">
      <svg className="dg" viewBox={`0 0 ${W} ${rows.includes(true) ? 92 : 76}`} role="img" aria-label={`Timeline: ${bars.map((b) => `${b.who} from ${b.from} to ${b.to}`).join(", ")}`}>
        {bars.map((b, i) => (
          <g key={i} className={`dg-bar tone-${names.indexOf(b.who) % 6}${/idle|–|-/i.test(b.who) ? " idle" : ""}`}>
            <rect x={x(b.from)} y={8} width={x(b.to) - x(b.from)} height={38} rx={3} />
            {x(b.to) - x(b.from) > b.who.length * 8 && <text x={(x(b.from) + x(b.to)) / 2} y={33}>{b.who}</text>}
          </g>
        ))}
        {ticks.map((t, i) => <text key={t} className="dg-small" x={x(t)} y={rows[i] ? 80 : 64}>{t}</text>)}
      </svg>
    </div>
  );
}

/** The head of a disk, from stop to stop. */
function Path({ stops, max }: { stops: number[]; max: number }) {
  const W = 640, gap = 26, x = (c: number) => 42 + (c / max) * (W - 84), y = (i: number) => 34 + i * gap;
  return (
    <div className="dg-box">
      <svg className="dg" viewBox={`0 0 ${W} ${y(stops.length - 1) + 18}`} role="img" aria-label={`The head goes ${stops.join(", ")}`}>
        <path className="dg-axis" d={`M${x(0)} 18H${x(max)}M${x(0)} 13v10M${x(max)} 13v10`} />
        <text className="dg-small" x={x(0)} y={10}>0</text>
        <text className="dg-small" x={x(max)} y={10}>{max}</text>
        <polyline className="dg-line" points={stops.map((s, i) => `${x(s)},${y(i)}`).join(" ")} />
        {stops.map((s, i) => {
          // On the side the line comes towards, and a little up: the line goes on below it.
          const left = i ? s < stops[i - 1] : stops[1] > s, through = i > 0 && i < stops.length - 1 && stops[i + 1] > s === s > stops[i - 1];
          return (
            <g key={i}>
              <circle className={i ? "dg-dot" : "dg-dot first"} cx={x(s)} cy={y(i)} r={4.5} />
              <text className="dg-small" x={x(s) + (left ? -10 : 10)} y={y(i) + (through ? -2 : 5)} style={{ textAnchor: left ? "end" : "start" }}>{s}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

type At = [number, number];
const cross = (a: At, b: At, c: At, d: At) => {
  const side = (p: At, q: At, r: At) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
};

/** Places the nodes round an oval, in the order that makes the fewest lines cross. */
function placed(nodes: string[], edges: [string, string, number][]): Map<string, At> {
  const n = nodes.length, spots = nodes.map((_, i): At => [300 - Math.cos((2 * Math.PI * i) / n) * 250, 135 - Math.sin((2 * Math.PI * i) / n) * 105]);
  let best: string[] = nodes, least = Infinity;
  const count = (order: string[]) => {
    const at = new Map(order.map((v, i) => [v, spots[i]]));
    let c = 0;
    edges.forEach(([a, b], i) => {
      const [p, q] = [at.get(a)!, at.get(b)!];
      c += Math.hypot(p[0] - q[0], p[1] - q[1]) / 5000;
      for (const [u, v] of edges.slice(i + 1)) if (new Set([a, b, u, v]).size === 4 && cross(p, q, at.get(u)!, at.get(v)!)) c++;
    });
    return c;
  };
  // The first node stays on the left. Seven nodes have 720 orders, so all are tried.
  const walk = (order: string[], rest: string[]) => {
    if (!rest.length) {
      const c = count(order);
      if (c < least) [best, least] = [order, c];
    }
    rest.forEach((v, i) => walk([...order, v], [...rest.slice(0, i), ...rest.slice(i + 1)]));
  };
  walk([nodes[0]], nodes.slice(1));
  return new Map(best.map((v, i) => [v, spots[i]]));
}

/** An arrow from rim to rim. Bent when there is one back as well, so both can be seen. */
function arrow(p: At, q: At, both: boolean): string {
  const l = Math.hypot(q[0] - p[0], q[1] - p[1]), u: At = [(q[0] - p[0]) / l, (q[1] - p[1]) / l], bend = both ? 26 : 0;
  const mid: At = [(p[0] + q[0]) / 2 - u[1] * bend, (p[1] + q[1]) / 2 + u[0] * bend];
  const rim = (c: At, r: number): At => {
    const d = Math.hypot(mid[0] - c[0], mid[1] - c[1]);
    return [c[0] + ((mid[0] - c[0]) / d) * r, c[1] + ((mid[1] - c[1]) / d) * r];
  };
  const a = rim(p, 18), z = rim(q, 21), d = Math.hypot(z[0] - mid[0], z[1] - mid[1]), v: At = [(z[0] - mid[0]) / d, (z[1] - mid[1]) / d];
  const wing = (s: number): At => [z[0] - v[0] * 12 - s * v[1] * 6, z[1] - v[1] * 12 + s * v[0] * 6];
  return `M${a}Q${mid} ${z}M${wing(1)}L${z}L${wing(-1)}`;
}

function Graph({ nodes, edges, directed, strong = [] }: Extract<Fig, { kind: "graph" }>) {
  const at = placed(nodes, edges), on = (a: string, b: string) => strong.some(([p, q]) => (p === a && q === b) || (!directed && p === b && q === a));
  // Where a weight can stand: on its line, away from the other weights, lines and nodes.
  const taken: At[] = [...at.values()];
  const spot = (a: At, b: At, others: [At, At][]): At => {
    const clear = (p: At) => Math.min(...taken.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1])), ...others.map(([c, d]) => {
      const l = Math.hypot(d[0] - c[0], d[1] - c[1]), t = Math.max(0, Math.min(1, ((p[0] - c[0]) * (d[0] - c[0]) + (p[1] - c[1]) * (d[1] - c[1])) / (l * l)));
      return 1.6 * Math.hypot(p[0] - c[0] - t * (d[0] - c[0]), p[1] - c[1] - t * (d[1] - c[1]));
    }), 36);
    const best = [0.5, 0.42, 0.58, 0.34, 0.66, 0.27, 0.73].map((t): At => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]).reduce((p, q) => (clear(q) > clear(p) + 2 ? q : p));
    taken.push(best);
    return best;
  };
  const lines = edges.map(([a, b, w]) => ({ a, b, w, p: at.get(a)!, q: at.get(b)! }));
  return (
    <div className="dg-box">
      <svg className="dg dg-graph" viewBox="0 0 600 270" role="img" aria-label={`Graph with the edges ${edges.map(([a, b, w]) => `${a}${b}${w ? ` ${w}` : ""}`).join(", ")}${strong.length ? `. Marked: ${strong.map((s) => s.join("")).join(", ")}` : ""}`}>
        {lines.map((l) => <path key={l.a + l.b} className={`dg-edge${on(l.a, l.b) ? " on" : ""}`} d={directed ? arrow(l.p, l.q, edges.some(([a, b]) => a === l.b && b === l.a)) : `M${l.p}L${l.q}`} />)}
        {lines.filter((l) => l.w > 0).map((l) => {
          const [x, y] = spot(l.p, l.q, lines.filter((o) => o !== l).map((o) => [o.p, o.q]));
          return <text key={l.a + l.b} className={`dg-weight${on(l.a, l.b) ? " on" : ""}`} x={x} y={y} dominantBaseline="central">{l.w}</text>;
        })}
        {nodes.map((v) => (
          <g key={v} className={`dg-node${strong.some((s) => s.includes(v)) ? " on" : ""}`}>
            <circle cx={at.get(v)![0]} cy={at.get(v)![1]} r={19} />
            <text x={at.get(v)![0]} y={at.get(v)![1]} dominantBaseline="central">{v}</text>
          </g>
        ))}
      </svg>
    </div>
  );
}
