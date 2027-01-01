"use client";

import { useEffect, useMemo, useRef, type CSSProperties, type ReactNode } from "react";
import { callTree, cellText, chains, graph, heapTree, LINK, TREE, trees, type Dot, type Link } from "@/lib/code/layout";
import { isPlain, letters, moving, pointers, sameVal, shapeOf, stateAt, words, type Frame, type Obj, type Trace, type Val, type View } from "@/lib/code/trace";

/** The board for one moment of a run: what every variable of the running function holds. */

const PAIRS = [["lo", "hi"], ["low", "high"], ["left", "right"], ["l", "r"], ["start", "end"]];
type Places = [string[], string[]] | undefined;

export function Scene({ trace, view }: { trace: Trace; view: View }) {
  const now = stateAt(trace, view.at), before = stateAt(trace, view.was);
  const frame = now.frames.at(-1);
  const calls = useMemo(() => callTree(trace), [trace]);
  const still = useMemo(() => stillLists(trace), [trace]);
  if (!frame) return null;
  const old = before.frames.find((f) => f.id === frame.id);
  const was = new Map(old?.v);
  const at = trace.at?.[frame.d] ?? {};

  const small: [string, string, boolean][] = [];
  const figures: ReactNode[] = [];
  // Lists that are only read stand side by side above the rest. One that grows would push its neighbours around.
  const given: ReactNode[] = [];
  const marks = new Map<number, string[]>();
  let linked = false, treed = false;
  const shown = new Map<number, string>();

  const look = (name: string, v: Val, deep: boolean) => {
    const changed = !!old && name.indexOf(".") < 0 && !sameVal(was.get(name), v);
    const places = at[name];
    if (isPlain(v)) {
      const text = places && letters(v);
      if (text) given.push(<Cells key={name} name={name} items={text.map((c) => ({ text: c, hot: false }))} points={pointers(frame, places[0], text.length)} />);
      else small.push([name, v[1], changed]);
      return;
    }
    const shape = shapeOf(v, now.heap);
    const o = now.heap.get(v);
    if (shape === "chain" || shape === "tree") {
      if (shape === "chain") linked = true;
      else treed = true;
      marks.set(v, [...(marks.get(v) ?? []), name]);
      return;
    }
    if (!o) return;
    if (o.k === "obj" && deep) {
      // A thing with parts: each part is drawn like a variable.
      if (o.i.length === 0) small.push([name, o.n, changed]);
      for (const [n, x] of o.i) look(`${name}.${n}`, x, false);
      return;
    }
    const twin = shown.get(v);
    if (twin) {
      small.push([name, `the same list as ${twin}`, changed]);
      return;
    }
    shown.set(v, name);
    // An array never grows, so arrays stand side by side too. One that a name was just given to is marked.
    (o.k === "list" && (o.s || (shape !== "grid" && still.has(v))) ? given : figures).push(<Thing key={`${name}-${v}`} fresh={changed && o.k === "list" && !!o.s} moves={moving(trace, frame.id)} name={name} id={v} o={o} shape={shape} heap={now.heap} then={before.heap} frame={frame} places={places} />);
  };
  for (const [name, v] of frame.v) if (name !== "_") look(name, v, true);
  // A call that stands on nothing (root is None) still belongs to the tree its callers are in.
  for (const [, v] of now.frames.slice(0, -1).flatMap((f) => f.v)) {
    if (typeof v !== "number") continue;
    const shape = shapeOf(v, now.heap);
    if (shape === "chain") linked = true;
    if (shape === "tree") treed = true;
  }

  const callers = now.frames.slice(0, -1).filter((f) => f.n || f.v.length);
  const printed = trace.out.slice(0, view.out).trimEnd();
  const made = calls && <Figure name="calls so far"><Calls tree={calls} step={view.at} /></Figure>;
  return (
    <div className="scene">
      {(now.frames.length > 1 || calls) && (
        <p className="scene-path">
          {trace.steps[view.at].deep ? <span>{trace.steps[view.at].deep} more › </span> : null}
          {[...callers.slice(-4), frame].map((f, i, all) => <span key={f.id} className={i === all.length - 1 ? "on" : ""}>{f.n || "program"}{i < all.length - 1 && " › "}</span>)}
        </p>
      )}
      {(small.length > 0 || linked || treed) && (
        // Kept when it is empty, or the nodes would jump up and down between calls.
        <dl className="vars">
          {small.map(([n, v, hot]) => (
            <div key={n} className={hot ? "hot" : ""}>
              <dt>{n}</dt>
              <dd key={v}>{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {(linked || treed) && (
        <div className="given">
          {linked && <Figure name=""><Chains trace={trace} step={view.at} was={view.was} marks={marks} /></Figure>}
          {treed && <Figure name=""><Tree {...trees(trace, view.at)} marks={marks} path={pathOf(now.frames)} /></Figure>}
          {figures.length + given.length === 0 && made}
        </div>
      )}
      {given.length > 0 && <div className="given">{given}</div>}
      {figures}
      {!((linked || treed) && figures.length + given.length === 0) && made}
      {printed && (
        <Figure name="printed"><pre className="printed">{printed.split("\n").slice(-6).join("\n")}</pre></Figure>
      )}
      {!small.length && !figures.length && !given.length && !linked && !treed && <p className="scene-empty">Nothing has a value yet.</p>}
    </div>
  );
}

/** Lists that stay as they were made for the whole run. */
function stillLists(trace: Trace) {
  const first = new Map<number, number>(), changed = new Set<number>();
  for (const s of trace.steps) for (const [id, v] of Object.entries(s.h)) {
    if ((first.get(+id) ?? v) !== v) changed.add(+id);
    first.set(+id, v);
  }
  return new Set([...first.keys()].filter((id) => !changed.has(id)));
}

/** Nodes the functions still waiting are standing on. */
const pathOf = (frames: Frame[]) => new Set(frames.slice(0, -1).flatMap((f) => f.v.map(([, v]) => v)).filter((v): v is number => typeof v === "number"));

/** The shape stands beside the name of an array: most mistakes with them are about that. */
const Shape = ({ s }: { s?: string }) => (s ? <small className="shape">{s.replaceAll(", ", " × ").replace(",)", ")").slice(1, -1)}</small> : null);

function Figure({ name, fresh, shape, children }: { name: string; fresh?: boolean; shape?: string; children: ReactNode }) {
  return (
    <figure className={`fig${fresh ? " fresh" : ""}`}>
      {name && <figcaption>{name}<Shape s={shape} /></figcaption>}
      <div className="fig-body">{children}</div>
    </figure>
  );
}

function Thing({ fresh, name, id, o, shape, heap, then, frame, places, moves }: { fresh: boolean; moves: Set<string>; name: string; id: number; o: Obj; shape: string; heap: Map<number, Obj>; then: Map<number, Obj>; frame: Frame; places: Places }) {
  const was = then.get(id);
  if (shape === "graph") return <Figure name={name}><Net o={o} heap={heap} frame={frame} /></Figure>;
  if (shape === "grid" && o.k === "list") return <Grid fresh={fresh} name={name} o={o} heap={heap} then={then} frame={frame} places={places} moves={moves} />;
  if (o.k === "dict") {
    const held = was?.k === "dict" ? was.i : null;
    return (
      <Figure name={name}>
        {o.i.length === 0 ? <span className="none">empty</span> : (
          <table className="pairs"><tbody>
            <tr>{o.i.map(([k], i) => <th key={i}>{cellText(k, heap)}</th>)}{o.m && <th>…</th>}</tr>
            <tr>{o.i.map(([k, v], i) => <td key={i} className={held && !sameVal(held.find(([x]) => sameVal(x, k))?.[1], v) ? "hot" : ""}>{cellText(v, heap)}</td>)}</tr>
          </tbody></table>
        )}
      </Figure>
    );
  }
  if (o.k === "set") {
    const held = was?.k === "set" ? was.i : null;
    return <Figure name={name}>{o.i.length === 0 ? <span className="none">empty</span> : <span className="bag">{[...o.i].sort((a, b) => cellText(a, heap).localeCompare(cellText(b, heap), "en", { numeric: true })).map((v) => <span key={words(v, heap)} className={held && !held.some((x) => sameVal(x, v)) ? "hot" : ""}>{cellText(v, heap)}</span>)}{o.m ? "…" : ""}</span>}</Figure>;
  }
  if (o.k === "list") {
    const held = was?.k === "list" ? was.i : null;
    const diff = held && held.length === o.i.length ? o.i.flatMap((v, i) => (sameVal(v, held[i]) ? [] : [i])) : [];
    const swap = held && diff.length === 2 && sameVal(held[diff[0]], o.i[diff[1]]) && sameVal(held[diff[1]], o.i[diff[0]]) ? diff : null;
    const items = o.i.map((v, i) => ({
      text: cellText(v, heap),
      hot: !!held && !sameVal(v, held[i]) && (held.length <= o.i.length || i >= o.i.length),
      from: swap?.includes(i) ? swap[0] + swap[1] - 2 * i : 0,
    }));
    const tree = (/heap/i.test(name) || /heap|sift/i.test(frame.n)) && items.length > 1 && items.length <= 31 && !o.m;
    return (
      <>
        <Cells name={name} fresh={fresh} shape={o.s} items={items} more={o.m} points={pointers(frame, places?.[0] ?? [], o.i.length + (o.m ?? 0))} />
        {tree && <Figure name={`${name} as a tree`}><Tree {...heapTree(items.map((i) => i.text))} marks={new Map(pointers(frame, places?.[0] ?? [], items.length).map((p) => [p.at, [p.name]]))} hot={new Set(items.flatMap((x, i) => (x.hot ? [i] : [])))} /></Figure>}
      </>
    );
  }
  return <Figure name={name}><span className="none">{o.k === "other" ? o.i : o.n}</span></Figure>;
}

interface Cell {
  text: string;
  hot: boolean;
  from?: number;
}
function Cells({ name, fresh, shape, items, points, more }: { name: string; fresh?: boolean; shape?: string; items: Cell[]; points: { name: string; at: number }[]; more?: number }) {
  const wide = Math.max(2, ...items.map((i) => i.text.length));
  const w = Math.max(40, wide * 9.5 + 18);
  const pair = PAIRS.map((p) => p.map((n) => points.find((x) => x.name === n)?.at)).find((p) => p.every((x) => x !== undefined)) as [number, number] | undefined;
  const lane = points.map((p, i) => points.slice(0, i).filter((q) => q.at === p.at).length);
  const box = useRef<HTMLDivElement>(null);
  const first = points[0]?.at ?? items.findIndex((i) => i.hot);
  useEffect(() => {
    const el = box.current;
    if (!el || first < 0 || el.scrollWidth <= el.clientWidth) return;
    const x = (first + 1) * w;
    if (x < el.scrollLeft + w || x > el.scrollLeft + el.clientWidth - w) el.scrollTo({ left: x - el.clientWidth / 2, behavior: "smooth" });
  }, [first, w]);
  return (
    <figure className={`fig${fresh ? " fresh" : ""}`}>
      <figcaption>{name}<Shape s={shape} /></figcaption>
      <div className="fig-body" ref={box}>
        {items.length === 0 && !points.length ? <span className="none">empty</span> : (
          <div className="cells" style={{ "--w": `${w}px`, "--n": items.length, "--lanes": points.length ? Math.max(...lane) + 1 : 0 } as CSSProperties}>
            {items.map((c, i) => (
              <span key={c.from ? `${i}:${c.text}` : i} className={`cell${c.hot ? " hot" : ""}${pair && (i < pair[0] || i > pair[1]) ? " out" : ""}${c.from ? " swap" : ""}`} style={c.from ? ({ "--from": c.from } as CSSProperties) : undefined}>
                {c.text}
                <small>{i}</small>
              </span>
            ))}
            {more ? <span className="cell more">+{more}</span> : null}
            {points.map((p, i) => <b key={p.name} className="pointer" style={{ "--at": p.at, "--lane": lane[i] } as CSSProperties}>{p.name}</b>)}
          </div>
        )}
      </div>
    </figure>
  );
}

function Grid({ fresh, name, o, heap, then, frame, places, moves }: { fresh: boolean; moves: Set<string>; name: string; o: Obj & { k: "list" | "set" }; heap: Map<number, Obj>; then: Map<number, Obj>; frame: Frame; places: Places }) {
  const rows = o.i.map((v) => (heap.get(v as number) as { i: Val[] }).i);
  const r = pointers(frame, places?.[0] ?? [], rows.length), c = pointers(frame, places?.[1] ?? [], rows[0].length);
  const held = o.i.map((v) => then.get(v as number)).map((x) => (x?.k === "list" ? x.i : null));
  // The cell in hand is where the moving ones meet, not where the size of the table points.
  const live = (list: { name: string; at: number }[]) => (list.some((p) => moves.has(p.name)) ? list.filter((p) => moves.has(p.name)) : list).map((p) => p.at);
  const [hr, hc] = [live(r), live(c)];
  const names = (list: { name: string; at: number }[], i: number) => list.filter((p) => p.at === i).map((p) => p.name).join(" ");
  // Names over a narrow last column stick out on the right.
  const spill = Math.max(0, names(c, rows[0].length - 1).length * 5 - 16);
  return (
    <Figure name={name} fresh={fresh} shape={o.s}>
      <table className={`grid${o.s && !places?.[0].length && !places?.[1].length ? " unread" : ""}`} style={{ marginRight: spill }}>
        <thead><tr><td />{rows[0].map((_, j) => <th key={j}><b>{names(c, j)}</b><small>{j}</small></th>)}</tr></thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              <th><b>{names(r, i)}</b><small>{i}</small></th>
              {row.map((v, j) => <td key={j} className={`${held[i]?.[j] && !sameVal(held[i][j], v) ? "hot" : ""}${hr.includes(i) && hc.includes(j) ? " here" : ""}`}>{cellText(v, heap)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </Figure>
  );
}

/* ---------- pictures with arrows ---------- */

const Names = ({ names, x, y }: { names?: string[]; x: number; y: number }) => (names?.length ? <text className="mark" x={x} y={y} textAnchor="middle">{names.join(", ")}</text> : null);

function Chains({ trace, step, was, marks }: { trace: Trace; step: number; was: number; marks: Map<number, string[]> }) {
  const { dots, links } = chains(trace, step);
  const old = new Map(chains(trace, was).links.map((l) => [l.from, l.to]));
  const by = new Map(dots.map((d) => [d.id, d]));
  const w = Math.max(...dots.map((d) => d.x)) + LINK.w, h = Math.max(...dots.map((d) => d.y)) + LINK.h / 2 + 6;
  const half = LINK.box / 2;
  // Nodes reached from the right: their own end is drawn below, out of the way.
  const fromRight = new Set(links.filter((l) => by.get(l.from)!.y === by.get(l.to)!.y && by.get(l.from)!.x > by.get(l.to)!.x).map((l) => l.to));
  // Where an arrow comes in or goes out at the top, the names stand below.
  const busy = new Set(links.flatMap((l) => {
    const a = by.get(l.from)!, b = by.get(l.to)!;
    return a.y === b.y || (a.x === b.x && Math.abs(a.y - b.y) > LINK.h) ? [] : [a.y > b.y ? a.id : b.id];
  }));
  return (
    <svg width={w + 28} height={h} viewBox={`-28 0 ${w + 28} ${h}`} role="img" aria-label="Linked list">
      <Heads />
      {links.map(({ from, to }) => {
        const a = by.get(from)!, b = by.get(to)!;
        const next = a.y === b.y && b.x - a.x === LINK.w, prior = a.y === b.y && a.x - b.x === LINK.w;
        const d = from === to ? `M${a.x - 8} ${a.y - 17}c-14 -26 30 -26 17 -1`
          : next ? `M${a.x + half} ${a.y}H${b.x - half - 5}`
          : prior ? `M${a.x - half} ${a.y}H${b.x + half + 5}`
          : a.y === b.y ? `M${a.x} ${a.y + 17}C${a.x} ${a.y + 42} ${b.x} ${b.y + 42} ${b.x} ${b.y + 22}`
          // Past the node in between, on the left where no other arrow goes.
          : a.x === b.x && Math.abs(b.y - a.y) > LINK.h ? `M${a.x - half} ${a.y}C${a.x - half - 30} ${a.y} ${b.x - half - 30} ${b.y} ${b.x - half - 5} ${b.y}`
          // Up and down a little apart, so that two of them do not look like one.
          : `M${a.x + Math.sign(b.y - a.y) * 11} ${a.y + Math.sign(b.y - a.y) * 17}L${b.x + Math.sign(b.y - a.y) * 11} ${b.y - Math.sign(b.y - a.y) * 22}`;
        return <path key={from} className={`arrow${old.get(from) !== to ? " hot" : ""}`} d={d} markerEnd={old.get(from) !== to ? "url(#tip-hot)" : "url(#tip)"} />;
      })}
      {dots.map((d) => (
        <g key={d.id}>
          <rect className={`node${marks.has(d.id) ? " on" : ""}`} x={d.x - half} y={d.y - LINK.tall / 2} width={LINK.box} height={LINK.tall} rx="7" />
          <text x={d.x} y={d.y + 6} textAnchor="middle">{d.text}</text>
          {d.ends && <path className="stop" d={fromRight.has(d.id) ? `M${d.x} ${d.y + 17}v9m-7 0h14` : `M${d.x + half} ${d.y}h10m0 -7v14`} />}
          <Names names={marks.get(d.id)} x={d.x} y={busy.has(d.id) ? d.y + 34 : d.y - 24} />
        </g>
      ))}
    </svg>
  );
}

function Tree({ dots, links, w, h, marks, path, hot }: { dots: Dot[]; links: Link[]; w: number; h: number; marks: Map<number, string[]>; path?: Set<number>; hot?: Set<number> }) {
  const by = new Map(dots.map((d) => [d.id, d]));
  return (
    <svg width={w + 20} height={h + 14} viewBox={`-10 -14 ${w + 20} ${h + 14}`} role="img" aria-label="Tree">
      {links.map((l) => {
        const a = by.get(l.from), b = by.get(l.to);
        return a && b && <line key={`${l.from}-${l.to}`} className="arrow" x1={a.x} y1={a.y} x2={b.x} y2={b.y} />;
      })}
      {dots.map((d) => {
        const half = Math.max(TREE.r, d.text.length * 4.6 + 8);
        return (
          <g key={d.id}>
            <rect className={`node${marks.has(d.id) || hot?.has(d.id) ? " on" : path?.has(d.id) ? " path" : ""}`} x={d.x - half} y={d.y - TREE.r} width={half * 2} height={TREE.r * 2} rx={TREE.r} />
            <text x={d.x} y={d.y + 6} textAnchor="middle">{d.text}</text>
            <Names names={marks.get(d.id)} x={d.x} y={d.y - TREE.r - 5} />
          </g>
        );
      })}
    </svg>
  );
}

/** A graph, with the node in hand ringed and those already reached filled. */
function Net({ o, heap, frame }: { o: Obj; heap: Map<number, Obj>; frame: Frame }) {
  const { dots, edges, w, h } = useMemo(() => graph(o, heap), [o, heap]);
  const nodes = new Set(dots.map((d) => d.name));
  const standing = new Map<string, string[]>();
  const sets: string[] = [], keys: string[] = [];
  for (const [n, v] of frame.v) {
    if (isPlain(v)) {
      if (nodes.has(v[1])) standing.set(v[1], [...(standing.get(v[1]) ?? []), n]);
      continue;
    }
    const x = heap.get(v);
    if (x === o || !x) continue;
    if (x.k === "set") sets.push(...x.i.filter(isPlain).map((i) => i[1]));
    if (x.k === "dict" && x.i.length < nodes.size) keys.push(...x.i.map(([k]) => k).filter(isPlain).map((i) => i[1]));
  }
  const done = new Set(sets.length ? sets : keys);
  const wide = (text: string) => Math.max(17, text.length * 4.6 + 8);
  /** How far the edge of a node is from its middle, in that direction. */
  const rim = (d: { text: string }, ux: number, uy: number) => {
    const flat = wide(d.text) - 17;
    return Math.min(Math.abs(ux) > 0.01 ? (flat + 17) / Math.abs(ux) : Infinity, flat > 1 ? (Math.abs(uy) > 0.01 ? 17 / Math.abs(uy) : Infinity) : 17);
  };
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Graph">
      <Heads />
      {edges.map((e, i) => {
        const a = dots[e.from], b = dots[e.to];
        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1, ux = (b.x - a.x) / len, uy = (b.y - a.y) / len;
        const out = rim(a, ux, uy) + 1, into = rim(b, ux, uy) + (e.both ? 1 : 6);
        return (
          <g key={i}>
            <line className="arrow" x1={a.x + ux * out} y1={a.y + uy * out} x2={b.x - ux * into} y2={b.y - uy * into} markerEnd={e.both ? undefined : "url(#tip)"} />
            {e.weight && <text className="weight" x={a.x + (b.x - a.x) * 0.42 - uy * 12} y={a.y + (b.y - a.y) * 0.42 + ux * 12 + 5} textAnchor="middle">{e.weight}</text>}
          </g>
        );
      })}
      {dots.map((d) => {
        const half = wide(d.text);
        return (
          <g key={d.name}>
            <rect className={`node${standing.has(d.name) ? " on" : ""}${done.has(d.name) ? " done" : ""}`} x={d.x - half} y={d.y - 17} width={half * 2} height="34" rx="17" />
            <text x={d.x} y={d.y + 6} textAnchor="middle">{d.text}</text>
            <Names names={standing.get(d.name)} x={d.x} y={d.y - 22} />
          </g>
        );
      })}
    </svg>
  );
}

function Calls({ tree, step }: { tree: NonNullable<ReturnType<typeof callTree>>; step: number }) {
  const box = useRef<HTMLDivElement>(null);
  const open = tree.dots.filter((d) => d.call.s <= step);
  const live = open.findLast((d) => d.call.t === undefined || d.call.t >= step);
  useEffect(() => {
    const el = box.current?.parentElement;
    if (el && live && el.scrollWidth > el.clientWidth) el.scrollTo({ left: live.x - el.clientWidth / 2, behavior: "smooth" });
  }, [live]);
  return (
    <div className="calls" ref={box}>
      <svg width={tree.w} height={tree.h} viewBox={`0 0 ${tree.w} ${tree.h}`} role="img" aria-label="Tree of calls">
        {open.map((d) => {
          const up = d.call.p ? tree.dots[d.call.p - 1] : null;
          return up && <line key={d.n} className="arrow" x1={up.x} y1={up.y + 15} x2={d.x} y2={d.y - 15} />;
        })}
        {open.map((d) => {
          const done = d.call.t !== undefined && d.call.t < step;
          return (
            <g key={d.n}>
              <rect className={`node${d === live ? " on" : done ? " done" : " path"}`} x={d.x - d.w / 2 + 2} y={d.y - 15} width={d.w - 4} height="30" rx="8" />
              <text x={d.x} y={d.y + 5} textAnchor="middle">{d.text}</text>
              {(done || d.call.t === step) && d.call.r !== undefined && d.call.r !== "None" && <text className="mark" x={d.x} y={d.y + 31} textAnchor="middle">{d.call.r.length > 12 ? `${d.call.r.slice(0, 11)}…` : d.call.r}</text>}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

const Heads = () => (
  <defs>
    {["", "-hot"].map((n) => (
      <marker key={n} id={`tip${n}`} viewBox="0 0 10 10" refX="7" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path className={n ? "hot" : ""} d="M1 1L8 5L1 9" />
      </marker>
    ))}
  </defs>
);
