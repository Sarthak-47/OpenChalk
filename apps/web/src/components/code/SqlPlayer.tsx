"use client";

import { useEffect, useRef } from "react";
import { Icon } from "@/components/Icon";
import { sqlStory, type SqlStep } from "@/lib/code/sql";
import { Reel, useReel } from "./Reel";
import { Rows } from "./Rows";

/** A query, one step of the database at a time. `onLines` tells the editor which part of it is at work. */
export function SqlPlayer({ steps, title, onLines, onClose, onAsk }: { steps: SqlStep[]; title: string; onLines: (lines: [number, number] | null) => void; onClose: () => void; onAsk: (facts: string) => void }) {
  const reel = useReel(steps.length - 1, 3);
  const { at, go, playing } = reel;
  const step = steps[at];
  const board = useRef<HTMLDivElement>(null);
  const trail = useRef<HTMLOListElement>(null);
  useEffect(() => {
    onLines(step.lines ?? null);
    board.current?.scrollTo({ top: 0 });
    const box = trail.current, now = box?.querySelector<HTMLElement>("[aria-current]");
    if (box && now) box.scrollTo({ left: now.offsetLeft - box.clientWidth / 2 + now.clientWidth / 2, behavior: "smooth" });
  }, [step, onLines]);
  return (
    <section className="slate player-board" aria-label={title}>
      <header>
        <h2>{title}</h2>
        <button className="ib" aria-label="Close the board" onClick={onClose}><Icon name="cross" /></button>
        <ol className="trail" ref={trail}>
          {steps.map((s, i) => (
            <li key={i}>
              {s.over && s.over !== steps[i - 1]?.over && <span>{s.over}:</span>}
              <button className={i < at ? "been" : ""} aria-current={i === at ? "step" : undefined} onClick={() => go(i)}>{s.title}</button>
            </li>
          ))}
        </ol>
      </header>
      <div className="scene-wrap" ref={board}><Rows key={at} cols={step.cols} rows={step.rows} n={step.n} keep={step.keep} groups={step.groups} /></div>
      <div className="step-words" aria-live={playing ? "off" : "polite"}><p>{step.say}</p></div>
      <Reel reel={reel} unit="step" onAsk={() => onAsk(sqlStory(steps.slice(0, at + 1)).slice(0, 7900))} />
    </section>
  );
}
