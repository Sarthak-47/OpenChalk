"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { caption, story, target, viewsOf, type Trace } from "@/lib/code/trace";
import { useLocal } from "@/lib/useLocal";
import { Scene } from "./Scene";

const PACE: [string, number][] = [["Slow", 1900], ["Normal", 1000], ["Fast", 350]];

/** The run, one line at a time. Plays by itself or by hand. `onLine` tells the editor which line to light up. */
export function Player({ trace, code, title, onLine, onClose, onAsk }: { trace: Trace; code: string; title: string; onLine: (line: number | null) => void; onClose: () => void; onAsk: (facts: string) => void }) {
  const views = useMemo(() => viewsOf(trace), [trace]);
  const [n, setN] = useState(0);
  // Made only after a click, so there is a window. Someone who asked for less motion steps by hand.
  const [playing, setPlaying] = useState(() => !matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [pace, setPace] = useLocal("openchalk-code-pace", 1);
  const last = views.length - 1;
  const at = Math.min(n, last);
  const view = views[at];

  const board = useRef<HTMLDivElement>(null);

  useEffect(() => onLine(view?.line ?? null), [view, onLine]);
  // A tall table: keep the cell in hand in sight, without moving the page.
  useEffect(() => {
    const box = board.current;
    const cell = [...(box?.querySelectorAll(".here, .cells .hot, td.hot, .node.on") ?? [])].findLast((c) => !c.closest(".calls"));
    if (!box) return;
    const b = box.getBoundingClientRect();
    const made = box.querySelector(".fig.fresh")?.getBoundingClientRect();
    if (made) {
      if (made.top < b.top || made.height > b.height) box.scrollTop += made.top - b.top - 8;
      else if (made.bottom > b.bottom) box.scrollTop += made.bottom - b.bottom + 8;
      return;
    }
    if (!cell) return;
    const c = cell.getBoundingClientRect();
    if (c.top < b.top + 8) box.scrollTop -= b.top - c.top + b.height / 3;
    else if (c.bottom > b.bottom - 8) box.scrollTop += c.bottom - b.bottom + b.height / 3;
  }, [view]);
  useEffect(() => {
    if (!playing) return;
    const t = setTimeout(() => {
      if (at >= last) setPlaying(false);
      else setN(at + 1);
    }, at >= last ? 0 : (PACE[pace] ?? PACE[1])[1]);
    return () => clearTimeout(t);
  }, [playing, at, last, pace]);

  if (!view) return <section className="slate player-board"><p className="scene-empty">There is nothing to watch: no line ran.</p><button onClick={onClose}>Close</button></section>;
  const go = (to: number) => {
    setPlaying(false);
    setN(Math.max(0, Math.min(last, to)));
  };
  const { sum, says } = caption(trace, view, code);
  return (
    <section className="slate player-board" aria-label={title}>
      <header>
        <h2>{title}</h2>
        <button className="ib" aria-label="Close the board" onClick={onClose}><Icon name="cross" /></button>
      </header>
      <div className="scene-wrap" ref={board}><Scene trace={trace} view={view} /></div>
      <div className="step-words" aria-live={playing ? "off" : "polite"}>
        {sum && (
          <p className="sum">
            {target(sum) && <><code>{target(sum)}</code> = </>}<code>{sum.q}</code>
            {sum.w && <> <i>→</i> <code>{sum.w}</code></>} <i>→</i> <b className={sum.k === "if" ? (sum.r === "True" ? "yes" : "no") : ""}>{sum.r}</b>
          </p>
        )}
        {says.map((s, i) => <p key={i} className={view.error && i === says.length - 1 ? "wrong" : ""}>{s}</p>)}
        {at === last && trace.cut && <p className="wrong">{trace.cut === "steps" ? "The recording stops here, at 2,500 lines. Try a smaller input, or look for a loop that never ends." : "It printed too much, so the recording stops here."}</p>}
      </div>
      <div className="reel">
        <button className="ib" aria-label="One line back" disabled={at === 0} onClick={() => go(at - 1)}><Icon name="prev" /></button>
        <button className="ib go" aria-label={playing ? "Pause" : "Play"} onClick={() => {
          if (!playing && at === last) setN(0);
          setPlaying(!playing);
        }}><Icon name={playing ? "pause" : at === last ? "again" : "play"} /></button>
        <button className="ib" aria-label="One line on" disabled={at === last} onClick={() => go(at + 1)}><Icon name="next" /></button>
        <input type="range" min={0} max={last} value={at} aria-label="Step" aria-valuetext={`Step ${at} of ${last}`} onChange={(e) => go(Number(e.target.value))} />
        <span className="count">{at} / {last}</span>
        <button className="ghost" onClick={() => setPace((pace + 1) % PACE.length)} aria-label={`Speed: ${PACE[pace]?.[0] ?? "Normal"}`}>{PACE[pace]?.[0] ?? "Normal"}</button>
        <button className="ghost ask-step" onClick={() => {
          setPlaying(false);
          onAsk(story(trace, views.slice(0, at + 1), code, 0, 7));
        }}><Icon name="chat" /> Why this?</button>
      </div>
    </section>
  );
}
