"use client";

import katex from "katex";
import rough from "roughjs";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Annotate, Draw } from "@/lib/whiteboard/events";
import { describeDraw, type InkStroke, type OnBoard, type Pt } from "@/lib/whiteboard/ink";
import { BOARD_H, BOARD_W, BoardLayout, type Rect } from "@/lib/whiteboard/layout";
import { arrow, CHALK, connector, geometry, PINK, YELLOW, type Label, type Stroke } from "@/lib/whiteboard/shapes";

/**
 * The chalkboard. Items are drawn one at a time, like a real pen: strokes
 * trace along their paths, text and maths are written left to right, and a
 * chalk stick follows the point being drawn.
 */

export type BoardDraw = Draw & { points?: { x: number; y: number | null }[] };

interface Item {
  id: string;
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

function durationOf(d: BoardDraw): number {
  if (d.dur_ms) return d.dur_ms;
  switch (d.shape) {
    case "text":
      return Math.min(4000, 500 + d.text.length * 45);
    case "math":
      return Math.min(4500, 700 + d.latex.length * 55);
    case "box":
    case "circle":
      return 900 + d.label.length * 30;
    case "arrow":
      return 600;
    case "plot":
      return 2600;
    case "circuit":
      return 1500 + d.elements.length * 450;
    default:
      return 2600;
  }
}

/* ---------------- controller ---------------- */

export interface BoardApi {
  draw: (d: BoardDraw) => void;
  annotate: (a: Annotate) => void;
  clear: () => void;
  /** Milliseconds until the pen finishes everything queued. */
  busyFor: () => number;
}

/** What the student has drawn over the board. It goes when the board is wiped. */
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

export function useBoard() {
  const layout = useRef(new BoardLayout());
  const penFree = useRef(0);
  const [items, setItems] = useState<Item[]>([]);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [ink, setInkState] = useState<InkStroke[]>([]);
  const inkRef = useRef<InkStroke[]>([]);
  const setInk = useCallback((next: InkStroke[]) => {
    inkRef.current = next;
    setInkState(next);
  }, []);
  // Synchronous record of what is on the board, so an annotation that
  // arrives in the same tick as its target still finds it.
  const placed = useRef(new Map<string, Item>());

  const schedule = (dur: number) => {
    const now = performance.now();
    const start = Math.max(now, penFree.current);
    penFree.current = start + dur;
    return start;
  };

  const api: BoardApi = useMemo(
    () => ({
      draw(d) {
        if (placed.current.has(d.id)) return;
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
          const dur = durationOf(d);
          const item: Item = { id: d.id, draw: d, rect, start: schedule(dur), dur, ends };
          placed.current.set(item.id, item);
          setItems((xs) => [...xs, item]);
          return;
        }
        const { rect, newPage } = layout.current.place(d);
        const dur = durationOf(d);
        const start = schedule(dur);
        const item: Item = { id: d.id, draw: d, rect, start, dur };
        if (newPage) {
          placed.current = new Map([[item.id, item]]);
          setMarks([]);
          setInk([]);
          setItems([item]);
        } else {
          placed.current.set(item.id, item);
          setItems((xs) => [...xs, item]);
        }
      },
      annotate(a) {
        const target = placed.current.get(a.target);
        if (!target) return;
        if (a.op === "erase") {
          setItems((xs) => xs.map((x) => (x.id === a.target ? { ...x, erased: true } : x)));
          return;
        }
        const dur = 700;
        setMarks((ms) => [...ms, { id: a.id ?? `${a.target}-${a.op}-${ms.length}`, target: a.target, op: a.op, rect: target.rect, start: schedule(dur), dur }]);
      },
      clear() {
        layout.current.reset();
        placed.current = new Map();
        penFree.current = performance.now();
        setItems([]);
        setMarks([]);
        setInk([]);
      },
      busyFor() {
        return Math.max(0, penFree.current - performance.now());
      },
    }),
    [setInk],
  );

  const inkApi: InkApi = useMemo(
    () => ({
      add: (pts) => setInk([...inkRef.current, { pts }]),
      undo: () => {
        const last = inkRef.current.findLastIndex((s) => !s.sent);
        if (last >= 0) setInk(inkRef.current.filter((_, i) => i !== last));
      },
      markSent: () => setInk(inkRef.current.map((s) => ({ ...s, sent: true }))),
      pending: () => inkRef.current.filter((s) => !s.sent).map((s) => s.pts),
      items: () => [...placed.current.values()].filter((i) => i.draw.shape !== "arrow").map((i) => ({ id: i.id, what: describeDraw(i.draw), rect: i.rect })),
    }),
    [setInk],
  );

  return { api, items, marks, ink, inkApi };
}

/* ---------------- rendering ---------------- */

const gen = rough.generator();

function roughPaths(s: Stroke, seed: number) {
  const opts = { roughness: 1.1, bowing: 0.8, stroke: s.color ?? CHALK, strokeWidth: ("width" in s && s.width) || 2.6, seed };
  switch (s.kind) {
    case "line":
      return gen.toPaths(gen.linearPath(s.pts, opts));
    case "circle":
      return gen.toPaths(gen.circle(s.c[0], s.c[1], s.d, opts));
    case "ellipse":
      return gen.toPaths(gen.ellipse(s.c[0], s.c[1], s.w, s.h, opts));
    case "rect":
      return gen.toPaths(gen.rectangle(s.x, s.y, s.w, s.h, opts));
  }
}

type PenFn = (x: number, y: number) => void;

/** Animate a set of path elements in order, then reveal labels. */
function useTrace(start: number, dur: number, pathCount: number, onPen: PenFn, reveal?: (t: number) => [number, number] | null) {
  const paths = useRef<(SVGPathElement | null)[]>([]);
  const [labelT, setLabelT] = useState(0);
  useLayoutEffect(() => {
    const els = paths.current.slice(0, pathCount).filter((p): p is SVGPathElement => !!p);
    const lens = els.map((p) => p.getTotalLength());
    const total = lens.reduce((a, b) => a + b, 0) || 1;
    els.forEach((p, i) => {
      p.style.strokeDasharray = `${lens[i]} ${lens[i]}`;
      p.style.strokeDashoffset = String(lens[i]);
    });
    const strokeShare = reveal ? (els.length ? 0.75 : 0) : 1;
    let raf = 0;
    const tick = () => {
      const now = performance.now();
      const t = Math.min(1, Math.max(0, (now - start) / dur));
      if (now >= start) {
        const st = strokeShare ? Math.min(1, t / strokeShare) : 1;
        let left = st * total;
        let pen: [number, number] | null = null;
        els.forEach((p, i) => {
          const done = Math.min(lens[i], Math.max(0, left));
          p.style.strokeDashoffset = String(lens[i] - done);
          if (left > 0 && left <= lens[i]) {
            const pt = p.getPointAtLength(done);
            pen = [pt.x, pt.y];
          }
          left -= lens[i];
        });
        if (reveal) {
          const lt = strokeShare >= 1 ? 1 : Math.max(0, (t - strokeShare) / (1 - strokeShare));
          setLabelT(lt);
          if (lt > 0 && lt < 1) pen = reveal(lt);
        }
        if (pen && t < 1) onPen(pen[0], pen[1]);
      }
      if (t < 1) raf = requestAnimationFrame(tick);
      else setLabelT(1);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [start, dur, pathCount, onPen, reveal]);
  return { paths, labelT };
}

function Labels({ labels, t, clipId, rect }: { labels: Label[]; t: number; clipId: string; rect: Rect }) {
  if (labels.length === 0) return null;
  return (
    <g clipPath={t < 1 ? `url(#${clipId})` : undefined}>
      <defs>
        <clipPath id={clipId}>
          <rect x={rect.x - 120} y={rect.y - 120} width={(rect.w + 240) * t} height={rect.h + 240} />
        </clipPath>
      </defs>
      {labels.map((l, i) => (
        <text key={i} x={l.x} y={l.y} textAnchor={l.anchor ?? "start"} className="chalk-text" style={{ fontSize: (l.size ?? 24) * 1.1, fill: l.color ?? CHALK }}>
          {l.text}
        </text>
      ))}
    </g>
  );
}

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
  const reveal = useCallback(
    (t: number): [number, number] => [item.rect.x - 120 + (item.rect.w + 240) * t, item.rect.y + item.rect.h / 2 + Math.sin(t * 60) * 6],
    [item.rect],
  );
  const { paths, labelT } = useTrace(item.start, item.dur, pathInfos.length, onPen, labels.length ? reveal : undefined);
  return (
    <g style={{ opacity: item.erased ? 0.06 : 1, transition: "opacity 0.6s" }}>
      {pathInfos.map((p, i) => (
        <path key={i} ref={(el) => { paths.current[i] = el; }} d={p.d} stroke={p.stroke} strokeWidth={p.strokeWidth} fill="none" strokeLinecap="round" />
      ))}
      <Labels labels={labels} t={labelT} clipId={`clip-${item.id}`} rect={item.rect} />
    </g>
  );
});

/** Text and maths: written left to right inside a clip. */
const WrittenItem = memo(function WrittenItem({ item, onPen }: { item: Item; onPen: PenFn }) {
  const inner = useRef<HTMLDivElement>(null);
  const [t, setT] = useState(0);
  const [scale, setScale] = useState(1);
  const html = useMemo(() => {
    if (item.draw.shape === "math") return katex.renderToString(item.draw.latex, { displayMode: false, throwOnError: false, strict: "ignore", output: "html" });
    return null;
  }, [item.draw]);

  useLayoutEffect(() => {
    const el = inner.current;
    if (el && item.draw.shape === "math") {
      const s = Math.min(1, item.rect.w / Math.max(1, el.scrollWidth), item.rect.h / Math.max(1, el.scrollHeight));
      setScale(s);
    }
  }, [item, html]);

  useEffect(() => {
    let raf = 0;
    const { x, y, w, h } = item.rect;
    const tick = () => {
      const now = performance.now();
      const p = Math.min(1, Math.max(0, (now - item.start) / item.dur));
      setT(p);
      if (now >= item.start && p < 1) {
        // Pen moves along each line of writing.
        const lines = Math.max(1, Math.round(h / 50));
        const li = Math.min(lines - 1, Math.floor(p * lines));
        const lp = p * lines - li;
        onPen(x + w * lp, y + (li + 0.75) * (h / lines) + Math.sin(p * 90) * 5);
      }
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [item, onPen]);

  const { x, y, w, h } = item.rect;
  const lines = Math.max(1, Math.round(h / 50));
  const clipId = `w-${item.id}`;
  // Reveal line by line for multi-line text.
  const li = Math.min(lines - 1, Math.floor(t * lines));
  const lp = t >= 1 ? 1 : t * lines - li;
  return (
    <g style={{ opacity: item.erased ? 0.06 : 1, transition: "opacity 0.6s" }}>
      <defs>
        <clipPath id={clipId}>
          {Array.from({ length: lines }, (_, k) => (
            <rect key={k} x={x - 4} y={y + (k * h) / lines} height={h / lines + 2} width={k < li ? w + 8 : k === li ? (w + 8) * lp : 0} />
          ))}
        </clipPath>
      </defs>
      <foreignObject x={x} y={y} width={w + 40} height={h} clipPath={t < 1 ? `url(#${clipId})` : undefined}>
        {html !== null ? (
          <div className="math-box">
            <div ref={inner} style={{ transform: `scale(${scale})`, transformOrigin: "left center", whiteSpace: "nowrap" }} dangerouslySetInnerHTML={{ __html: html }} />
          </div>
        ) : (
          <div style={{ fontFamily: "var(--hand)", color: CHALK, fontSize: 34, lineHeight: "50px", width: w }}>
            {item.draw.shape === "text" ? item.draw.text : ""}
          </div>
        )}
      </foreignObject>
    </g>
  );
});

const MarkView = memo(function MarkView({ m, onPen }: { m: Mark; onPen: PenFn }) {
  const pad = 10;
  const r = { x: m.rect.x - pad, y: m.rect.y - pad, w: m.rect.w + 2 * pad, h: m.rect.h + 2 * pad };
  const strokes: Stroke[] =
    m.op === "circle"
      ? [{ kind: "ellipse", c: [r.x + r.w / 2, r.y + r.h / 2], w: r.w * 1.12, h: r.h * 1.25, color: PINK }]
      : m.op === "underline"
        ? [{ kind: "line", pts: [[r.x, r.y + r.h], [r.x + r.w, r.y + r.h - 4]], color: PINK, width: 3 }]
        : [];
  const pathInfos = useMemo(() => strokes.flatMap((s, i) => roughPaths(s, hash(m.id) + i)), [m.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const { paths } = useTrace(m.start, m.dur, pathInfos.length, onPen);
  const [t, setT] = useState(0);
  useEffect(() => {
    if (m.op !== "highlight") return;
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
  if (m.op === "highlight") return <rect x={r.x} y={r.y} width={r.w * t} height={r.h} fill={YELLOW} opacity={0.22} rx={6} />;
  return (
    <g>
      {pathInfos.map((p, i) => (
        <path key={i} ref={(el) => { paths.current[i] = el; }} d={p.d} stroke={p.stroke} strokeWidth={p.strokeWidth} fill="none" strokeLinecap="round" />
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

  const highlights = marks.filter((m) => m.op === "highlight");
  const others = marks.filter((m) => m.op !== "highlight");

  return (
    <svg className="board" viewBox={`0 0 ${BOARD_W} ${BOARD_H}`} role="img" aria-label="Tutor whiteboard">
      {highlights.map((m) => <MarkView key={m.id} m={m} onPen={onPen} />)}
      {items.map((it) =>
        it.draw.shape === "math" || it.draw.shape === "text" ? <WrittenItem key={it.id} item={it} onPen={onPen} /> : <ShapeItem key={it.id} item={it} onPen={onPen} />,
      )}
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
