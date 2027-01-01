"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { Icon } from "@/components/Icon";
import type { Standing } from "@/lib/drills/tries";

export interface Row extends Standing {
  id: string;
  title: string;
  about: string;
  course: string;
}

/** The time, once the page is on the screen. The server's clock may be another day. */
const opened = Date.now();
const never = () => () => {};
const useNow = () => useSyncExternalStore(never, () => opened, () => 0);

export function DrillList({ rows, mixes }: { rows: Row[]; mixes: Record<string, string> }) {
  const now = useNow();
  const wrong = rows.filter((r) => r.state === "wrong"), due = rows.filter((r) => r.due && r.due <= now).sort((a, b) => a.due! - b.due!);
  const again = [...wrong, ...due].slice(0, 5);
  const asked = rows.reduce((n, r) => n + r.asked, 0), right = rows.reduce((n, r) => n + r.right, 0), solid = rows.filter((r) => r.state === "solid").length;
  return (
    <>
      <p className="muted">{asked === 0 ? `${rows.length} kinds of question. Two right in a row, without help, and a kind counts as solid.` : `${asked} answered, ${right} right. ${solid} of ${rows.length} kinds are solid.`}</p>
      {again.length > 0 && (
        <section>
          <h2>Worth another go</h2>
          <ul className="rows">
            {again.map((r) => <li key={r.id}><Link href={`/numericals/${r.id}`}><Icon name="again" /><b>{r.title}</b><span>{r.state === "wrong" ? "Wrong last time" : "It has been a while"}</span></Link></li>)}
          </ul>
        </section>
      )}
      <div className="problem-topics drills">
        {Object.entries(mixes).map(([course, first]) => {
          const all = rows.filter((r) => r.course === course);
          return (
            <section key={course} aria-label={course}>
              <div className="row between">
                <h3>{course} <span className="muted">{all.filter((r) => r.state === "solid").length}/{all.length}</span></h3>
                <Link className="small" href={`/numericals/${first}?mix=1`} aria-label={`Mix all of ${course}`}>Mix them</Link>
              </div>
              <ul className="rows">
                {all.map((r) => (
                  <li key={r.id}>
                    <Link href={`/numericals/${r.id}`} title={r.about}>
                      {r.state === "solid" ? <span className="solved" role="img" aria-label="Solid"><Icon name="check" /></span> : <i className={`not-yet${r.state === "new" ? "" : " half"}`} aria-label={r.state === "new" ? "Not started" : "Started"} role="img" />}
                      <b>{r.title}</b>
                      <span>{r.asked > 0 ? `${r.right} of ${r.asked}` : ""}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </>
  );
}
