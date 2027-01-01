"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { Md } from "@/components/Md";
import type { Step } from "@/lib/drills/types";
import { Figure } from "./Figure";

/** The way to the answer on the board, one step at a time, so the next one can be tried first. */
export function WorkedOut({ steps, onAsk }: { steps: Step[]; onAsk: (step: number) => void }) {
  const [n, setN] = useState(1);
  const last = useRef<HTMLLIElement>(null), moved = useRef(false);
  useEffect(() => {
    if (moved.current) last.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [n]);
  const show = (to: number) => {
    moved.current = true;
    setN(to);
  };
  const more = n < steps.length;
  return (
    <section className="slate worked-out" aria-label="Worked out">
      <ol>
        {steps.slice(0, n).map((s, i) => (
          <li key={i} ref={i === n - 1 ? last : undefined}>
            <h3>{s.title}</h3>
            {s.figure && <Figure figure={s.figure} />}
            <Md text={s.explain} />
          </li>
        ))}
      </ol>
      <footer className="row">
        {more && <button className="go" onClick={() => show(n + 1)}>Next step <Icon name="arrow" /></button>}
        {more && steps.length - n > 1 && <button onClick={() => show(steps.length)}>Show all</button>}
        <span className="count">{n} / {steps.length}</span>
        <button onClick={() => onAsk(n - 1)}><Icon name="chat" /> Why this step?</button>
      </footer>
    </section>
  );
}
