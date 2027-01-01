"use client";

import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { Icon } from "@/components/Icon";

export interface Row {
  id: string;
  title: string;
  topic: string;
  level: 1 | 2 | 3;
  state: "" | "started" | "solved";
  due: number | null;
}
const LEVELS = ["All", "Warm-up", "Standard", "Hard"];

/** The time, once the page is on the screen. The server's clock may be another day. */
const opened = Date.now();
const never = () => () => {};
const useNow = () => useSyncExternalStore(never, () => opened, () => 0);

export function ProblemList({ rows }: { rows: Row[] }) {
  const [level, setLevel] = useState(0);
  const now = useNow();
  const due = rows.filter((r) => r.due && r.due <= now).sort((a, b) => a.due! - b.due!);
  const solved = rows.filter((r) => r.state === "solved").length;
  const next = rows.find((r) => r.state === "started") ?? rows.find((r) => r.state === "");
  const topics = [...new Set(rows.map((r) => r.topic))];
  return (
    <>
      {due.length > 0 && (
        <section>
          <h2>Worth doing again</h2>
          <p className="muted">You solved these a while ago. Doing them once more, from nothing, is what makes them stay.</p>
          <ul className="rows">
            {due.slice(0, 5).map((r) => <li key={r.id}><Link href={`/code/${r.id}`}><Icon name="again" /><b>{r.title}</b><span>{r.topic}</span></Link></li>)}
          </ul>
        </section>
      )}
      <section>
        <div className="row between practise">
          <h2>Practise</h2>
          <div className="segmented" role="group" aria-label="Level">
            {LEVELS.map((l, i) => <button key={l} aria-pressed={level === i} onClick={() => setLevel(i)}>{l}</button>)}
          </div>
        </div>
        <p className="muted">{solved === 0 ? `${rows.length} problems, from warm-ups to hard ones.` : `${solved} of ${rows.length} solved.`}{next && solved > 0 && <> Next up: <Link href={`/code/${next.id}`}>{next.title}</Link>.</>}</p>
        <div className="problem-topics">
          {topics.map((t) => {
            const all = rows.filter((r) => r.topic === t), list = all.filter((r) => !level || r.level === level);
            return list.length > 0 && (
              <section key={t}>
                <h3>{t} <span className="muted">{all.filter((r) => r.state === "solved").length}/{all.length}</span></h3>
                <ul className="rows">
                  {list.map((r) => (
                    <li key={r.id}>
                      <Link href={`/code/${r.id}`}>
                        {r.state === "solved" ? <span className="solved" aria-label="Solved"><Icon name="check" /></span> : <i className={`not-yet${r.state ? " half" : ""}`} aria-label={r.state ? "Started" : "Not started"} role="img" />}
                        <b>{r.title}</b>
                        <span>{r.level > 1 ? LEVELS[r.level] : ""}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      </section>
    </>
  );
}
