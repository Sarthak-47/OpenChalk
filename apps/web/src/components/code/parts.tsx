"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "@/components/Icon";
import { Md } from "@/components/Md";
import type { Problem } from "@/lib/code/problems/types";
import { stopRunning } from "@/lib/code/runner";
import { coloured, type Lang } from "./Editor";
import type { Help } from "./useHelp";

/** What the Python page and the SQL page have in common. */

export const LEVELS = ["", "Warm-up", "Standard", "Hard"];
export const day = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "long" });
/** When a problem that was just solved comes back. */
export const backOn = (r: { passes: number; passedAt: string }) => Date.parse(r.passedAt) + [1, 3, 10, 30, 90][Math.min(r.passes, 4)] * 86_400_000;

/** Saves what is written, a moment after the last key and when the page is left. */
export function useKept(id: string, setError: (text: string) => void) {
  const unsaved = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const save = useCallback(() => {
    clearTimeout(timer.current);
    const now = unsaved.current;
    if (now === null) return;
    unsaved.current = null;
    fetch("/api/code", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, code: now }), keepalive: now.length < 60_000 })
      .then(async (r) => {
        if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error);
      })
      .catch((e) => {
        unsaved.current ??= now;
        setError((e as Error).message || "Your code could not be saved. It is still here: copy it before you leave the page.");
      });
  }, [id, setError]);
  useEffect(() => {
    addEventListener("pagehide", save);
    return () => {
      removeEventListener("pagehide", save);
      save();
      stopRunning();
    };
  }, [save]);
  const keep = useCallback((code: string) => {
    unsaved.current = code;
    clearTimeout(timer.current);
    timer.current = setTimeout(save, 900);
  }, [save]);
  /** Deletes a program of one's own. */
  const remove = useCallback(async () => {
    unsaved.current = null;
    clearTimeout(timer.current);
    await fetch(`/api/code?id=${encodeURIComponent(id)}`, { method: "DELETE" });
  }, [id]);
  return { save, keep, remove };
}

/** The task, whether it is due again, its hints, and an answer after the last of them. */
export function Brief({ problem, lang, solved, due, again, onAgain, looked, onLook, answer, children, note }: {
  problem: Problem;
  lang?: Lang;
  solved: boolean;
  due?: number | null;
  again: boolean;
  onAgain: () => void;
  looked: boolean;
  onLook: () => void;
  /** Plays the answer on the board. */
  answer: { busy: boolean; watch: () => void };
  children: ReactNode;
  note: ReactNode;
}) {
  const [hints, setHints] = useState(0);
  const [ready] = useState(() => !!due && due <= Date.now());
  return (
    <section className="brief">
      <p className="muted small">{problem.topic} · {LEVELS[problem.level]}{solved ? " · solved before" : ""}</p>
      {again && due && (
        <div className="notice">
          <p>{ready ? "Worth doing again. Try it from an empty start, without looking at your last answer." : `You have solved this. It is worth doing again from ${day(due)}.`}</p>
          <button onClick={onAgain}><Icon name="again" /> Start from scratch</button>
        </div>
      )}
      <Md text={problem.ask} />
      {children}
      <div className="hints">
        {problem.hints.slice(0, hints).map((h, i) => <div key={i} className="notice"><b>Hint {i + 1}</b><Md text={h} /></div>)}
        <div className="row">
          {hints < problem.hints.length && <button onClick={() => setHints(hints + 1)}>{hints ? "Another hint" : "Give me a hint"}</button>}
          {hints === problem.hints.length && !looked && <button onClick={onLook}>Show an answer</button>}
        </div>
        {looked && (
          <div className="answer">
            <div className="row between"><h2>One answer</h2><button disabled={answer.busy} onClick={answer.watch}><Icon name="play" /> Watch it run</button></div>
            <pre className="code-block">{coloured(problem.solution.trimEnd(), lang).map((l, i) => <div key={i}>{l.map(([k, t], j) => <span key={j} className={k && `t-${k}`}>{t}</span>)}{"\n"}</div>)}</pre>
            <p className="small muted">{note} Close it and write it yourself: that is the part that stays.</p>
          </div>
        )}
      </div>
    </section>
  );
}

/** After a pass: when to do it again, and what comes next. */
export function Later({ looked, back, next }: { looked: boolean; back: number | null; next?: { id: string; title: string } }) {
  return (
    <>
      {back && <p className="small muted">{looked ? "You had the answer in view, so" : "To keep it,"} do this one again on {day(back)}. It will be at the top of the Code page.</p>}
      {next && <Link className="btn primary" href={`/code/${next.id}`}>Next: {next.title} <Icon name="arrow" /></Link>}
    </>
  );
}

export function Wrong({ error }: { error: { text: string; help: string; line: number | null } }) {
  return (
    <div className="went-wrong">
      <p><code>{error.text}</code>{error.line ? ` on line ${error.line}` : ""}</p>
      {error.help && <p className="small">{error.help}</p>}
    </div>
  );
}

export function TutorSays({ help, close, box, reading = "your code" }: { help: Help; close: () => void; box: React.Ref<HTMLElement>; reading?: string }) {
  return (
    <section ref={box} className="card tutor-says" aria-live="polite">
      <header className="row between">
        <h2>{help.title}</h2>
        <button className="ib" aria-label="Close" onClick={close}><Icon name="cross" /></button>
      </header>
      {help.text && <Md text={help.text} />}
      {help.busy && !help.text && <p className="muted"><span className="spinner" /> Reading {reading}</p>}
      {help.error && <p className="notice bad" role="alert">{help.error}</p>}
    </section>
  );
}

export function AskForm({ onAsk, onExplain, about = "Ask about this code" }: { onAsk: (question: string) => void; onExplain?: () => void; about?: string }) {
  const [question, setQuestion] = useState("");
  return (
    <form className="ask-code" onSubmit={(e) => {
      e.preventDefault();
      if (!question.trim()) return;
      onAsk(question.trim());
      setQuestion("");
    }}>
      <input value={question} onChange={(e) => setQuestion(e.target.value)} aria-label={about} placeholder={about} maxLength={2000} />
      <button disabled={!question.trim()} type="submit">Ask</button>
      {onExplain && <button type="button" onClick={onExplain}>Explain it</button>}
    </form>
  );
}
