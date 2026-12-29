"use client";

import rough from "roughjs";
import { fontsReady, labelStrokes, pathOf, warmFonts, writingStrokes, type PenStroke } from "./writing";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Annotate } from "@/lib/whiteboard/events";
import { describeDraw, type InkStroke, type OnBoard, type Pt } from "@/lib/whiteboard/ink";
import { BOARD_H, BOARD_W, BoardLayout, COL_W, type Rect } from "@/lib/whiteboard/layout";
import { arrow, CHALK, connector, geometry, PINK, subscripts, YELLOW, type BoardDraw, type Label, type Stroke } from "@/lib/whiteboard/shapes";
import { writtenHtml } from "@/lib/whiteboard/written";

/**
 * The chalkboard. Items are drawn one at a time, like a real pen: strokes
 * trace along their paths, words and maths are written letter by letter, and
 * the chalk stick stays on the point being drawn.
 */

export type { BoardDraw };

interface Item {
  id: string;
  page: number;
  draw: BoardDraw;
  rect: Rect;
  start: number;
  dur: number;
  erased?: boolean;
  /** Arrow geometry, resolved when the arrow is added. */
  ends?: [[number, number], [number, number]];
}

interface Mark {
  id: string;
  page: number;
  target: string;
  op: Annotate["op"];
  rect: Rect;
  start: number;
  dur: number;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return Math.abs(h) % 2 ** 31;
}

/** How long the pen takes: about as fast as a quick lecturer writes. */
function durationOf(d: BoardDraw, symbols: number): number {
  if (d.dur_ms) return d.dur_ms;
  switch (d.shape) {
    case "math":
    case "matrix":
    case "table":
      return Math.min(7000, 400 + symbols * 95);
    case "answer":
      return Math.min(7000, 1000 + symbols * 95);
    case "text":
    case "list":
    case "step":
      return Math.min(7000, 350 + symbols * 62);
    case "heading":
      return Math.min(4500, 700 + symbols * 70);
    case "box":
    case "circle":
      return 900 + d.label.length * 60;
    case "arrow":
      return 600 + (d.label?.length ?? 0) * 60;
    case "circuit":
      return 1800 + d.elements.length * 600;
    case "network":
      return 4500;
    case "bars":
      return 1200 + d.labels.length * 600;
    case "code":
      return Math.min(7000, 350 + symbols * 45);
    case "graph":
      return Math.min(8000, 1200 + d.edges.length * 900);
    case "tree":
      return 1800 + d.branches.length * 900;
    default:
      return 3400;
  }
}

/** The size of written items as they will really look, from an off-screen copy. */
let ruler: HTMLDivElement | null = null;
function measure(d: BoardDraw): { size?: { w: number; h: number }; symbols: number } {
  const html = writtenHtml(d);
  if (html === null) return { symbols: 0 };
  if (!ruler) {
    ruler = document.createElement("div");
    ruler.className = "written ruler";
    ruler.setAttribute("aria-hidden", "true");
    document.body.append(ruler);
  }
  const wide = d.shape === "heading" ? BOARD_W - 64 : COL_W;
  ruler.style.maxWidth = `${wide}px`;
  ruler.innerHTML = html;
  const symbols = (ruler.textContent ?? "").replace(/[\s\u200b]/g, "").length;
  let [w, h] = [Math.ceil(ruler.scrollWidth) + 2, Math.ceil(ruler.offsetHeight)];
  if (w > wide) [w, h] = [wide, Math.max(44, Math.ceil(h * (wide / w)))];
  return { size: { w, h: Math.min(h, BOARD_H - 64) }, symbols };
}

/* ---------------- controller ---------------- */

export interface BoardApi {
  draw: (d: BoardDraw) => void;
  annotate: (a: Annotate) => void;
  /** Start a clean board. The old one is kept to look back at. */
  clear: () => void;
  /** Milliseconds until the pen finishes everything queued. */
  busyFor: () => number;
  /** Put things on the board at once, without the pen: an answer from before, or for a student who wants no motion. */
  still: (on: boolean) => void;
}

/** What the student has drawn over the board. It stays with its page. */
export interface InkApi {
  add: (pts: Pt[]) => void;
  /** Take back the last stroke the tutor has not seen. */
  undo: () => void;
  markSent: () => void;
  /** Strokes the tutor has not seen yet. */
  pending: () => Pt[][];
  /** What is on the board to circle or underline. */
  items: () => OnBoard[];
}

type PageInk = InkStroke & { page: number };

export function useBoard() {
  const layout = useRef(new BoardLayout());
  const penFree = useRef(0);
  const atOnce = useRef(false);
  const [allItems, setItems] = useState<Item[]>([]);
  const [allMarks, setMarks] = useState<Mark[]>([]);
  const [allInk, setInkState] = useState<PageInk[]>([]);
  /** The page the pen has reached, and the one being looked back at. */
  const [penPage, setPenPage] = useState(0);
  const [back, setBack] = useState<number | null>(null);
  const shown = useRef(0);
  const inkRef = useRef<PageInk[]>([]);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const setInk = useCallback((next: PageInk[]) => {
    inkRef.current = next;
    setInkState(next);
  }, []);
  // Synchronous record of what is on the board, so an annotation that
  // arrives in the same tick as its target still finds it.
  const placed = useRef(new Map<string, Item>());

  useEffect(() => {
    warmFonts();
    const all = timers.current;
    return () => all.forEach(clearTimeout);
  }, []);

  const schedule = (dur: number) => {
    const now = performance.now();
    const start = Math.max(now, penFree.current);
    penFree.current = start + dur;
    return start;
  };

  /** Turn to a page when the pen gets there, not before it has finished the last one. */
  const turnTo = useCallback((page: number, at: number) => {
    const go = () => {
      shown.current = page;
      setPenPage(page);
      setBack(null);
    };
    const wait = at - performance.now();
    if (wait <= 0) return go();
    const t = setTimeout(() => {
      timers.current.delete(t);
      go();
    }, wait);
    timers.current.add(t);
  }, []);

  const api: BoardApi = useMemo(
    () => ({
      still(on) {
        atOnce.current = on;
      },
      draw(d) {
        if (placed.current.has(d.id)) return;
        const page = () => layout.current.page;
        if (d.shape === "arrow") {
          const a = placed.current.get(d.from);
          const b = placed.current.get(d.to);
          if (!a || !b) return;
          const ends = connector(a.rect, b.rect);
          const rect = {
            x: Math.min(ends[0][0], ends[1][0]),
            y: Math.min(ends[0][1], ends[1][1]),
            w: Math.abs(ends[0][0] - ends[1][0]),
            h: Math.abs(ends[0][1] - ends[1][1]),
          };
          const dur = atOnce.current ? 1 : durationOf(d, 0);
          const item: Item = { id: d.id, page: page(), draw: d, rect, start: schedule(dur), dur, ends };
          placed.current.set(item.id, item);
          setItems((xs) => [...xs, item]);
          return;
        }
        const { size, symbols } = measure(d);
        const title = [...placed.current.values()].find((i) => i.draw.shape === "heading");
        let { rect, newPage } = layout.current.place(d, size);
        const dur = atOnce.current ? 1 : durationOf(d, symbols);
        const start = schedule(dur);
        const added: Item[] = [];
        if (newPage) {
          placed.current = new Map();
          if (title && d.shape !== "heading") {
            // The title comes along to the new page, already written.
            layout.current.reset();
            const again: Item = { ...title, id: `${title.draw.id}~${page()}`, page: page(), start: 0, dur: 1, rect: layout.current.place(title.draw, { w: title.rect.w, h: title.rect.h }).rect };
            placed.current.set(again.id, again);
            added.push(again);
            rect = layout.current.place(d, size).rect;
          }
          newPage = false;
          turnTo(page(), start);
        }
        const item: Item = { id: d.id, page: page(), draw: d, rect, start, dur };
        placed.current.set(item.id, item);
        setItems((xs) => [...xs, ...added, item]);
      },
      annotate(a) {
        const target = placed.current.get(a.target);
        if (!target) return;
        if (a.op === "erase") {
          setItems((xs) => xs.map((x) => (x.id === target.id && x.page === target.page ? { ...x, erased: true } : x)));
          return;
        }
        const dur = atOnce.current ? 1 : 700;
        const start = schedule(dur);
        setMarks((ms) => [...ms, { id: `${a.target}-${a.op}-${ms.length}`, page: target.page, target: a.target, op: a.op, rect: target.rect, start, dur }]);
      },
      clear() {
        // Nothing written since the last clean board: keep it.
        if (placed.current.size === 0) return;
        layout.current.reset();
        placed.current = new Map();
        turnTo(layout.current.page, penFree.current);
      },
      busyFor() {
        return Math.max(0, penFree.current - performance.now());
      },
    }),
    [turnTo],
  );

  const inkApi: InkApi = useMemo(
    () => ({
      add: (pts) => setInk([...inkRef.current, { pts, page: shown.current }]),
      undo: () => {
        const last = inkRef.current.findLastIndex((s) => !s.sent);
        if (last >= 0) setInk(inkRef.current.filter((_, i) => i !== last));
      },
      markSent: () => setInk(inkRef.current.map((s) => ({ ...s, sent: true }))),
      pending: () => inkRef.current.filter((s) => !s.sent).map((s) => s.pts),
      items: () => [...placed.current.values()].filter((i) => i.draw.shape !== "arrow").map((i) => ({ id: i.draw.id, what: describeDraw(i.draw), rect: i.rect })),
    }),
    [setInk],
  );

  // Pages with something on them, so blank ones are never stepped through.
  const pages = useMemo(() => [...new Set(allItems.map((i) => i.page))].filter((p) => p <= penPage), [allItems, penPage]);
  const view = back ?? penPage;
  return {
    api,
    inkApi,
    items: useMemo(() => allItems.filter((i) => i.page === view), [allItems, view]),
    marks: useMemo(() => allMarks.filter((m) => m.page === view), [allMarks, view]),
    ink: useMemo(() => allInk.filter((s) => s.page === view), [allInk, view]),
    pages: {
      count: pages.length,
      at: Math.max(0, pages.indexOf(view)),
      live: view === penPage,
      go: (to: number) => setBack(pages[to] === undefined || pages[to] === penPage ? null : pages[to]),
    },
  };
}

/* ---------------- rendering ---------------- */

const gen = rough.generator();

function roughPaths(s: Stroke, seed: number) {
  // One pass per line, so the chalk goes over each line once.
  const opts = { disableMultiStroke: true, roughness: 1.1, bowing: 0.8, stroke: s.color ?? CHALK, strokeWidth: ("width" in s && s.width) || 2.6, seed };
  switch (s.kind) {
    case "line":
      return s.smooth ? [{ d: pathOf(s.pts), stroke: opts.stroke, strokeWidth: opts.strokeWidth }] : gen.toPaths(gen.linearPath(s.pts, { ...opts, roughness: opts.strokeWidth < 2 ? 0.4 : 1.1 }));
    case "circle":
      return gen.toPaths(gen.circle(s.c[0], s.c[1], s.d, opts));
    case "ellipse":
      return gen.toPaths(gen.ellipse(s.c[0], s.c[1], s.w, s.h, opts));
    case "rect":
      return gen.toPaths(gen.rectangle(s.x, s.y, s.w, s.h, opts));
  }
}

type PenFn = (x: number, y: number) => void;

/** How much slower the pen goes over letters than over long lines. */
const WRITING = 1.7;

/**
 * Draw path elements one after another between `start` and `start + dur`. The
 * chalk stays on the point being drawn, and lifts across the gaps in between.
 */
function traceAll(els: SVGPathElement[], start: number, dur: number, onPen: PenFn, onDone?: () => void): () => void {
  const parts = els.map((p) => {
    const len = Math.max(0.5, p.getTotalLength());
    p.style.strokeDasharray = `${len} ${len + 20}`;
    // Fully hidden: a round cap would otherwise leave a dot at the start.
    p.style.strokeDashoffset = String(len + 10);
    const a = p.getPointAtLength(0);
    const b = p.getPointAtLength(len);
    return { p, len, a, b, cost: len * (p.dataset.writing ? WRITING : 1), lift: 0 };
  });
  let total = 0;
  parts.forEach((s, i) => {
    const prev = parts[i - 1];
    if (prev) s.lift = Math.hypot(s.a.x - prev.b.x, s.a.y - prev.b.y) * 0.3;
    total += s.lift + s.cost;
  });
  // Less motion asked for: each item appears whole when its turn comes.
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let raf = 0;
  let at = 0;
  let before = 0;
  const tick = () => {
    const now = performance.now();
    const t = still ? Number(now >= start) : Math.min(1, Math.max(0, (now - start) / dur));
    if (now >= start && parts.length) {
      const pos = t * total;
      while (at < parts.length && before + parts[at].lift + parts[at].cost <= pos) {
        parts[at].p.style.strokeDashoffset = "0";
        before += parts[at].lift + parts[at].cost;
        at++;
      }
      const s = parts[at];
      if (s && t < 1) {
        const into = pos - before;
        if (into < s.lift) {
          const u = into / s.lift;
          const from = parts[at - 1].b;
          onPen(from.x + (s.a.x - from.x) * u, from.y + (s.a.y - from.y) * u - Math.sin(u * Math.PI) * Math.min(12, s.lift * 0.5));
        } else {
          const done = ((into - s.lift) / s.cost) * s.len;
          s.p.style.strokeDashoffset = String(s.len - done);
          const pt = s.p.getPointAtLength(done);
          onPen(pt.x, pt.y);
        }
      }
    }
    if (t < 1) raf = requestAnimationFrame(tick);
    else {
      parts.forEach((x) => (x.p.style.strokeDashoffset = "0"));
      onDone?.();
    }
  };
  tick();
  return () => cancelAnimationFrame(raf);
}

/** The mask that uncovers writing where the chalk has been. */
function Uncover({ id, rect, strokes, paths }: { id: string; rect: Rect; strokes: PenStroke[]; paths: React.RefObject<SVGGElement | null> }) {
  return (
    <mask id={id} maskUnits="userSpaceOnUse" x={rect.x - 200} y={rect.y - 200} width={rect.w + 400} height={rect.h + 400}>
      <g ref={paths}>
        {strokes.map((s, i) => (
          <path key={i} data-writing="1" d={pathOf(s.pts)} stroke="#fff" strokeWidth={s.width} fill="none" strokeLinecap="round" strokeLinejoin="round" style={{ strokeDasharray: "0 99999" }} />
        ))}
      </g>
    </mask>
  );
}

const pathsIn = (g: SVGGElement | null) => [...(g?.querySelectorAll("path") ?? [])];

/** Diagrams: the lines first, then each label written letter by letter. */
const ShapeItem = memo(function ShapeItem({ item, onPen }: { item: Item; onPen: PenFn }) {
  const seed = hash(item.id);
  const { strokes, labels } = useMemo(() => {
    if (item.draw.shape === "arrow" && item.ends) {
      const g = { strokes: arrow(item.ends[0], item.ends[1], YELLOW), labels: [] as Label[] };
      if (item.draw.label) g.labels.push({ x: (item.ends[0][0] + item.ends[1][0]) / 2, y: (item.ends[0][1] + item.ends[1][1]) / 2 - 12, text: item.draw.label, anchor: "middle", color: YELLOW });
      return g;
    }
    return geometry(item.draw, item.rect);
  }, [item]);
  const pathInfos = useMemo(() => strokes.flatMap((s, i) => roughPaths(s, seed + i)), [strokes, seed]);
  const lines = useRef<SVGGElement>(null);
  const words = useRef<SVGGElement>(null);
  const mask = useRef<SVGGElement>(null);
  const [writing, setWriting] = useState<PenStroke[] | null>(null);
  const [done, setDone] = useState(false);

  useLayoutEffect(() => {
    let live = true;
    const read = () => live && setWriting(labelStrokes([...(words.current?.querySelectorAll("text") ?? [])]));
    if (!words.current?.childElementCount) read();
    else void fontsReady(words.current).then(read);
    return () => {
      live = false;
    };
  }, [labels]);

  useLayoutEffect(() => {
    if (!writing) return;
    return traceAll([...pathsIn(lines.current), ...pathsIn(mask.current)], item.start, item.dur, onPen, () => setDone(true));
  }, [writing, item, onPen]);

  const id = `mask-${item.id}`;
  return (
    <g style={{ opacity: item.erased ? 0.06 : 1, transition: "opacity 0.6s" }}>
      <g ref={lines}>
        {pathInfos.map((p, i) => (
          <path key={i} d={p.d} stroke={p.stroke} strokeWidth={p.strokeWidth} fill="none" strokeLinecap="round" style={{ strokeDasharray: "0 99999" }} />
        ))}
      </g>
      {!done && writing && <Uncover id={id} rect={item.rect} strokes={writing} paths={mask} />}
      <g ref={words} mask={done ? undefined : `url(#${id})`} style={{ visibility: writing ? undefined : "hidden" }}>
        {labels.map((l, i) => (
          <text key={i} x={l.x} y={l.y} textAnchor={l.anchor ?? "start"} className="chalk-text" style={{ fontSize: (l.size ?? 24) * 1.1, fill: l.color ?? CHALK }}>
            {subscripts(l.text).map((p, k) => (p.sub ? <tspan key={k} dy="0.28em" fontSize="0.72em">{p.text}</tspan> : <tspan key={k} dy={k > 0 ? "-0.2em" : undefined}>{p.text}</tspan>))}
          </text>
        ))}
      </g>
    </g>
  );
});

/** Lines the pen adds around writing: a title's underline, a box round an answer. */
function around(item: Item): Stroke[] {
  const { x, y, w, h } = item.rect;
  if (item.draw.shape === "heading") return [{ kind: "line", pts: [[x, y + h - 6], [x + w, y + h - 9]], color: YELLOW, width: 3 }];
  if (item.draw.shape === "answer") return [{ kind: "rect", x: x + 2, y: y + 3, w: w - 4, h: h - 6, color: YELLOW }];
  return [];
}

/** Words and maths, written letter by letter. */
const WrittenItem = memo(function WrittenItem({ item, html, onPen }: { item: Item; html: string; onPen: PenFn }) {
  const frame = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const mask = useRef<SVGGElement>(null);
  const extra = useRef<SVGGElement>(null);
  const [writing, setWriting] = useState<PenStroke[] | null>(null);
  const [done, setDone] = useState(false);
  const lines = useMemo(() => around(item).flatMap((s, i) => roughPaths(s, hash(item.id) + i)), [item]);

  useLayoutEffect(() => {
    let live = true;
    const el = inner.current;
    if (!el) return;
    void fontsReady(el).then(() => {
      if (!live || !frame.current) return;
      const s = Math.min(1, item.rect.w / Math.max(1, el.scrollWidth), item.rect.h / Math.max(1, el.scrollHeight));
      el.style.transform = s < 0.995 ? `scale(${s})` : "";
      setWriting(writingStrokes(el, frame.current, item.rect));
    });
    return () => {
      live = false;
    };
  }, [item, html]);

  useLayoutEffect(() => {
    if (!writing) return;
    return traceAll([...pathsIn(mask.current), ...pathsIn(extra.current)], item.start, item.dur, onPen, () => setDone(true));
  }, [writing, item, onPen]);

  const { x, y, w, h } = item.rect;
  const id = `mask-${item.id}`;
  return (
    <g style={{ opacity: item.erased ? 0.06 : 1, transition: "opacity 0.6s" }}>
      {!done && writing && <Uncover id={id} rect={item.rect} strokes={writing} paths={mask} />}
      <g mask={done ? undefined : `url(#${id})`} style={{ visibility: writing ? undefined : "hidden" }}>
        <foreignObject x={x} y={y} width={w + 40} height={h}>
          <div ref={frame} style={{ width: w, height: h }}>
            <div ref={inner} className="written" style={{ transformOrigin: "left top", width: "max-content", maxWidth: item.draw.shape === "heading" ? undefined : COL_W }} dangerouslySetInnerHTML={{ __html: html }} />
          </div>
        </foreignObject>
      </g>
      <g ref={extra}>
        {lines.map((p, i) => (
          <path key={i} d={p.d} stroke={p.stroke} strokeWidth={p.strokeWidth} fill="none" strokeLinecap="round" style={{ strokeDasharray: "0 99999" }} />
        ))}
      </g>
    </g>
  );
});

/** A ring round something, kept on the board: near the edge it is moved and made narrower, not cut off. */
function ringAround(r: Rect): Stroke {
  const [x0, x1] = [Math.max(8, r.x - r.w * 0.06), Math.min(BOARD_W - 8, r.x + r.w * 1.06)];
  const [y0, y1] = [Math.max(8, r.y - r.h * 0.125), Math.min(BOARD_H - 8, r.y + r.h * 1.125)];
  return { kind: "ellipse", c: [(x0 + x1) / 2, (y0 + y1) / 2], w: x1 - x0, h: y1 - y0, color: PINK };
}

const MarkView = memo(function MarkView({ m, onPen }: { m: Mark; onPen: PenFn }) {
  // Over a line of writing this is a marker pen or a ring; over a whole list or drawing they would run across the words, so that gets a frame.
  const op = (m.op === "highlight" && m.rect.h > 130) || (m.op === "circle" && m.rect.h > 90) ? "box" : m.op;
  const pad = op === "box" ? 18 : 10;
  const r = { x: m.rect.x - pad, y: m.rect.y - pad, w: m.rect.w + 2 * pad, h: m.rect.h + 2 * pad };
  const strokes: Stroke[] =
    op === "circle"
      ? [ringAround(r)]
      : op === "underline"
        ? [{ kind: "line", pts: [[r.x, r.y + r.h], [r.x + r.w, r.y + r.h - 4]], color: PINK, width: 3 }]
        : op === "box"
          ? [{ kind: "rect", x: r.x, y: r.y, w: r.w, h: r.h, color: YELLOW }]
          : [];
  const pathInfos = useMemo(() => strokes.flatMap((s, i) => roughPaths(s, hash(m.id) + i)), [m.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const lines = useRef<SVGGElement>(null);
  useLayoutEffect(() => traceAll(pathsIn(lines.current), m.start, m.dur, onPen), [m, onPen]);
  const [t, setT] = useState(0);
  useEffect(() => {
    if (op !== "highlight") return;
    let raf = 0;
    const tick = () => {
      const p = Math.min(1, Math.max(0, (performance.now() - m.start) / m.dur));
      setT(p);
      if (p > 0 && p < 1) onPen(r.x + r.w * p, r.y + r.h * 0.8);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [m, onPen]); // eslint-disable-line react-hooks/exhaustive-deps
  if (op === "highlight") return <rect x={r.x} y={r.y} width={r.w * t} height={r.h} fill={YELLOW} opacity={0.22} rx={6} />;
  return (
    <g ref={lines}>
      {pathInfos.map((p, i) => (
        <path key={i} style={{ strokeDasharray: "0 99999" }} d={p.d} stroke={p.stroke} strokeWidth={p.strokeWidth} fill="none" strokeLinecap="round" />
      ))}
    </g>
  );
});

export function Board({ items, marks }: { items: Item[]; marks: Mark[] }) {
  const pen = useRef<SVGGElement>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onPen = useCallback<PenFn>((x, y) => {
    const el = pen.current;
    if (!el) return;
    el.setAttribute("transform", `translate(${x} ${y})`);
    el.style.opacity = "1";
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => {
      if (pen.current) pen.current.style.opacity = "0";
    }, 350);
  }, []);

  // On a phone the board is wider than the screen: go along with the chalk, unless the student scrolls back.
  const svg = useRef<SVGSVGElement>(null);
  const followed = useRef(new Set<string>());
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    for (const { id, rect, start } of [...items, ...marks]) {
      if (followed.current.has(id) || !rect.w) continue;
      followed.current.add(id);
      const t = setTimeout(() => {
        timers.current.delete(t);
        const view = svg.current?.parentElement;
        if (!view || view.scrollWidth <= view.clientWidth + 8) return;
        const k = svg.current!.getBoundingClientRect().width / BOARD_W;
        view.scrollTo({ left: rect.x * k - 8, top: (rect.y + rect.h) * k - view.clientHeight * 0.85, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
      }, Math.max(0, start - performance.now()));
      timers.current.add(t);
    }
  }, [items, marks]);
  useEffect(() => {
    const waiting = timers.current;
    return () => waiting.forEach(clearTimeout);
  }, []);

  const highlights = marks.filter((m) => m.op === "highlight");
  const others = marks.filter((m) => m.op !== "highlight");

  return (
    <svg ref={svg} className="board" viewBox={`0 0 ${BOARD_W} ${BOARD_H}`} role="img" aria-label="Tutor whiteboard">
      {highlights.map((m) => <MarkView key={m.id} m={m} onPen={onPen} />)}
      {items.map((it) => {
        const html = writtenHtml(it.draw);
        return html !== null ? <WrittenItem key={it.id} item={it} html={html} onPen={onPen} /> : <ShapeItem key={it.id} item={it} onPen={onPen} />;
      })}
      {others.map((m) => <MarkView key={m.id} m={m} onPen={onPen} />)}
      <g ref={pen} style={{ opacity: 0, transition: "opacity 0.25s" }} pointerEvents="none">
        {/* chalk stick, tip at (0,0) */}
        <g transform="rotate(-35)">
          <rect x={-5} y={-62} width={11} height={58} rx={3} fill="#efe9da" stroke="#bdb5a1" strokeWidth={1.2} />
          <path d="M -5 -6 L 0 0 L 6 -6 Z" fill="#f7f3ea" />
        </g>
      </g>
    </svg>
  );
}
