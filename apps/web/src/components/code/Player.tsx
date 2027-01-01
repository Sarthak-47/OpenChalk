"use client";

import { useEffect, useMemo, useRef } from "react";
import { Icon } from "@/components/Icon";
import { caption, story, target, viewsOf, type Trace } from "@/lib/code/trace";
import { Reel, useReel } from "./Reel";
import { Scene } from "./Scene";

/** The run, one line at a time. Plays by itself or by hand. `onLine` tells the editor which line to light up. */
export function Player({ trace, code, title, onLine, onClose, onAsk }: { trace: Trace; code: string; title: string; onLine: (line: number | null) => void; onClose: () => void; onAsk: (facts: string) => void }) {
  const views = useMemo(() => viewsOf(trace), [trace]);
  const reel = useReel(views.length - 1);
  const { at, last, playing } = reel;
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

  if (!view) return <section className="slate player-board"><p className="scene-empty">There is nothing to watch: no line ran.</p><button onClick={onClose}>Close</button></section>;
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
      <Reel reel={reel} onAsk={() => onAsk(story(trace, views.slice(0, at + 1), code, 0, 7))} />
    </section>
  );
}
