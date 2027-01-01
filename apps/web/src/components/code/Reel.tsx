"use client";

import { useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { useLocal } from "@/lib/useLocal";

const PACE: [string, number][] = [["Slow", 1900], ["Normal", 1000], ["Fast", 350]];

/** Where a recording stands. Plays by itself or by hand. `times` is how much longer than a line of code each step stays. */
export function useReel(last: number, times = 1) {
  const [n, setN] = useState(0);
  // Made only after a click, so there is a window. Someone who asked for less motion steps by hand.
  const [playing, setPlaying] = useState(() => !matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [pace, setPace] = useLocal("openchalk-code-pace", 1);
  const at = Math.min(n, last);
  useEffect(() => {
    if (!playing) return;
    const t = setTimeout(() => {
      if (at >= last) setPlaying(false);
      else setN(at + 1);
    }, at >= last ? 0 : (PACE[pace] ?? PACE[1])[1] * times);
    return () => clearTimeout(t);
  }, [playing, at, last, pace, times]);
  const go = (to: number) => {
    setPlaying(false);
    setN(Math.max(0, Math.min(last, to)));
  };
  return { at, last, playing, setPlaying, go, restart: () => setN(0), pace, setPace };
}

export function Reel({ reel, unit = "line", onAsk }: { reel: ReturnType<typeof useReel>; unit?: "line" | "step"; onAsk: () => void }) {
  const { at, last, playing, setPlaying, go, restart, pace, setPace } = reel;
  return (
    <div className="reel">
      <button className="ib" aria-label={`One ${unit} back`} disabled={at === 0} onClick={() => go(at - 1)}><Icon name="prev" /></button>
      <button className="ib go" aria-label={playing ? "Pause" : "Play"} onClick={() => {
        if (!playing && at === last) restart();
        setPlaying(!playing);
      }}><Icon name={playing ? "pause" : at === last ? "again" : "play"} /></button>
      <button className="ib" aria-label={`One ${unit} on`} disabled={at === last} onClick={() => go(at + 1)}><Icon name="next" /></button>
      <input type="range" min={0} max={last} value={at} aria-label="Step" aria-valuetext={`Step ${at} of ${last}`} onChange={(e) => go(Number(e.target.value))} />
      <span className="count">{at} / {last}</span>
      <button className="ghost" onClick={() => setPace((pace + 1) % PACE.length)} aria-label={`Speed: ${PACE[pace]?.[0] ?? "Normal"}`}>{PACE[pace]?.[0] ?? "Normal"}</button>
      <button className="ghost ask-step" onClick={() => {
        setPlaying(false);
        onAsk();
      }}><Icon name="chat" /> Why this?</button>
    </div>
  );
}
