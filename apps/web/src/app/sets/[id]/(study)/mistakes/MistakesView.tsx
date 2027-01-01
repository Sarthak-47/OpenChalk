"use client";

import Link from "next/link";
import { useState } from "react";
import { Cite } from "@/components/Cite";
import { Icon } from "@/components/Icon";
import { Md } from "@/components/Md";
import { PageHead } from "@/components/PageHead";
import { postJson } from "@/lib/client";
import { pattern, WHY, WHYS, type Mistake, type Why } from "@/lib/mistakes-shared";

const FROM: Record<string, string> = { quiz: "Quiz", blank: "Quiz", test: "Written test", mock: "Mock exam", solve: "Problem", viva: "Viva", gate: "GATE-style paper", tutor: "Lesson" };
const PAGE = 20;
const day = (t: string) => new Date(/Z$/.test(t) ? t : `${t.replace(" ", "T")}Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

export function MistakesView({ setId, initial }: { setId: string; initial: Mistake[] }) {
  const [all, setAll] = useState(initial);
  const [show, setShow] = useState<"open" | "fixed">("open");
  const [only, setOnly] = useState<Why | null>(null);
  const [most, setMost] = useState(PAGE);
  const [error, setError] = useState("");

  const open = all.filter((m) => !m.fixed);
  const fixed = all.length - open.length;
  const list = all.filter((m) => m.fixed === (show === "fixed") && (!only || m.why === only));
  const top = pattern(all);
  const topic = top && all.find((m) => m.why === top.why && !m.fixed)?.topic;

  async function change(m: Mistake, to: Partial<Mistake>, body: object) {
    setError("");
    setAll((a) => a.map((x) => (x.uid === m.uid ? { ...x, ...to } : x)));
    try {
      await postJson(`/api/sets/${setId}/mistakes`, { uid: m.uid, ...body });
    } catch (e) {
      setAll((a) => a.map((x) => (x.uid === m.uid ? m : x)));
      setError((e as Error).message);
    }
  }

  if (!all.length)
    return (
      <>
        <PageHead title="My mistakes" sub="Every question you got wrong, and what to do about it." />
        <div className="read empty">
          <p>Nothing here yet. Questions you miss in quizzes, tests, problems and vivas are kept here until you can answer them.</p>
          <Link className="btn primary" href={`/sets/${setId}/quiz`}>Take a quiz</Link>
        </div>
      </>
    );

  return (
    <>
      <PageHead title="My mistakes" sub="Say why each one went wrong. A slip needs something else than a gap." />
      <div className="read stack">
        {top && (
          <section className="card stack tight">
            <h2>What goes wrong most: {WHY[top.why].many}</h2>
            <p>{top.n} of the {top.of} you have sorted. {WHY[top.why].advice}</p>
            {(top.why === "gap" || top.why === "mixed") && (
              <p><Link className="btn" href={`/sets/${setId}/${top.why === "gap" ? "live" : "teach"}${topic ? `?topic=${encodeURIComponent(topic)}` : ""}`}>{top.why === "gap" ? "Go over it with the live tutor" : "Explain it to Dev"}</Link></p>
            )}
          </section>
        )}
        <div className="row">
          <div className="segmented" role="group" aria-label="Which mistakes">
            <button aria-pressed={show === "open"} onClick={() => { setShow("open"); setMost(PAGE); }}>To fix ({open.length})</button>
            <button aria-pressed={show === "fixed"} onClick={() => { setShow("fixed"); setMost(PAGE); }}>Fixed ({fixed})</button>
          </div>
          {all.some((m) => m.why) && (
            <select aria-label="Only this kind" value={only ?? ""} onChange={(e) => { setOnly((e.target.value || null) as Why | null); setMost(PAGE); }}>
              <option value="">Every kind</option>
              {WHYS.map((w) => <option key={w} value={w}>{WHY[w].label}</option>)}
            </select>
          )}
        </div>
        {error && <p className="notice bad small" role="alert">{error}</p>}
        {list.length === 0 && <p className="muted">{only ? "None of this kind." : show === "open" ? "All fixed. Nothing left to go over." : "None yet. A mistake is fixed once you answer it right later, or recall its flashcard after a few days."}</p>}
        {list.slice(0, most).map((m) => (
          <article key={m.uid} className="card stack tight mistake">
            <p className="small muted">{FROM[m.activity] ?? "Practice"}, {day(m.at)}{m.times > 1 && `, missed ${m.times} times`}{m.topic && `, ${m.topic}`}</p>
            <h2><Md text={m.question} inline /></h2>
            {m.given && <div className="answered"><Icon name="cross" /><div><span className="sr-only">You answered: </span><Md text={m.given} /></div></div>}
            {m.expected && (
              <details className="what-you-said">
                <summary>Try it again in your head, then check</summary>
                <Md text={m.expected} />
                <Cite c={m.citation} />
              </details>
            )}
            <div className="row" role="group" aria-label="Why it went wrong">
              {WHYS.map((w) => <button key={w} type="button" className="chip" aria-pressed={m.why === w} onClick={() => void change(m, { why: m.why === w ? null : w }, { why: m.why === w ? null : w })}>{WHY[w].label}</button>)}
            </div>
            {!m.hasCard && m.expected && <p><button className="ghost" onClick={() => void change(m, { hasCard: true }, { card: true })}><Icon name="plus" /> Make a flashcard of it</button></p>}
          </article>
        ))}
        {list.length > most && <p><button onClick={() => setMost(most + PAGE)}>Show more</button></p>}
      </div>
    </>
  );
}
