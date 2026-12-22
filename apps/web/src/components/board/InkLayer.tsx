"use client";

import { useRef, useState } from "react";
import { boundsOf, type InkStroke, type Pt } from "@/lib/whiteboard/ink";
import { BOARD_H, BOARD_W } from "@/lib/whiteboard/layout";

const path = (pts: Pt[]) => (pts.length === 1 ? `M${pts[0]}h.1` : `M${pts.map((p) => p.map((n) => n.toFixed(1)).join(" ")).join("L")}`);

/** The student's chalk, over the tutor's, in the same coordinates. */
export function InkLayer({ strokes, active, onStart, onStroke }: { strokes: InkStroke[]; active: boolean; onStart: () => void; onStroke: (pts: Pt[]) => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const line = useRef<Pt[] | null>(null);
  const [live, setLive] = useState<Pt[]>([]);

  const at = (e: { clientX: number; clientY: number }): Pt => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.current!.getScreenCTM()!.inverse());
    return [p.x, p.y];
  };
  const finish = () => {
    if (line.current?.length) onStroke(line.current);
    line.current = null;
    setLive([]);
  };

  return (
    <svg
      ref={svg}
      className={`ink ${active ? "active" : ""}`}
      viewBox={`0 0 ${BOARD_W} ${BOARD_H}`}
      aria-hidden="true"
      onPointerDown={(e) => {
        if (!active || e.button !== 0 || line.current) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        onStart();
        line.current = [at(e)];
        setLive(line.current);
      }}
      onPointerMove={(e) => {
        if (!line.current) return;
        // Every point the pen passed, not just one per frame.
        const all = e.nativeEvent.getCoalescedEvents?.() ?? [];
        line.current = [...line.current, ...(all.length ? all : [e.nativeEvent]).map(at)];
        setLive(line.current);
      }}
      onPointerUp={finish}
      onPointerCancel={finish}
    >
      {strokes.map((s, i) => <path key={i} d={path(s.pts)} className={s.sent ? "sent" : undefined} />)}
      {live.length > 0 && <path d={path(live)} />}
    </svg>
  );
}

/** Handwriting as a picture: dark on white, cropped close. */
export function inkToPng(strokes: Pt[][]): string {
  const b = boundsOf(strokes);
  const pad = 40;
  const scale = Math.min(2, 1200 / (b.w + 2 * pad));
  const c = document.createElement("canvas");
  c.width = Math.max(200, Math.round((b.w + 2 * pad) * scale));
  c.height = Math.max(120, Math.round((b.h + 2 * pad) * scale));
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, c.width, c.height);
  g.scale(scale, scale);
  g.translate(pad - b.x, pad - b.y);
  g.lineWidth = 4;
  g.lineCap = g.lineJoin = "round";
  g.strokeStyle = "#111";
  g.stroke(new Path2D(strokes.map(path).join("")));
  return c.toDataURL("image/png");
}
