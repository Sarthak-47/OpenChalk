"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Md } from "@/components/Md";
import { NeedSources, PageHead } from "@/components/PageHead";
import { SummaryCard } from "@/components/Summary";
import { postJson } from "@/lib/client";
import type { SessionSummary } from "@/lib/tutor/session";

type Msg = { role: string; content: string };
type Stage = "worked" | "faded" | "solo";
const STAGES: [Stage, string][] = [["worked", "Show me one"], ["faded", "Finish one"], ["solo", "On my own"]];
const LEVELS = [["", "Normal pace"], ["missed", "I missed class"], ["exam", "Exam depth"]] as const;

export function TutorChat({ setId, initial, hasSources }: { setId: string; initial: Msg[]; hasSources: boolean }) {
  const [msgs, setMsgs] = useState<Msg[]>(initial);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [lesson, setLesson] = useState<Stage | null>(null);
  const [level, setLevel] = useState("");
  const [summary, setSummary] = useState<SessionSummary | null>(null);
  const [summarizing, setSummarizing] = useState(false);
  const [error, setError] = useState("");
  const abort = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (msgs.length) end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [msgs]);

  async function send(text: string, stage = lesson) {
    if (!text.trim() || busy) return;
    setBusy(true);
    setError("");
    setInput("");
    setMsgs((m) => [...m, { role: "user", content: text }, { role: "assistant", content: "" }]);
    abort.current = new AbortController();
    try {
      const res = await fetch(`/api/sets/${setId}/tutor`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ thread: "main", message: text, lesson: stage ?? undefined, level: level || undefined }),
        signal: abort.current.signal,
      });
      if (!res.ok || !res.body) throw new Error((await res.json().catch(() => ({}))).error ?? "Tutor failed.");
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        setMsgs((m) => [...m.slice(0, -1), { role: "assistant", content: m[m.length - 1].content + value }]);
      }
    } catch (e) {
      if ((e as Error).name === "AbortError") {
        // Stopped before the first word: no empty reply left behind.
        setMsgs((m) => (m.at(-1)?.content ? m : m.slice(0, -1)));
      } else {
        setError((e as Error).message);
        setMsgs((m) => (m.at(-1)?.content ? m : m.slice(0, -2)));
        setInput((v) => v || text);
      }
    } finally {
      setBusy(false);
    }
  }

  function startStage(s: Stage) {
    setLesson(s);
    const prompts: Record<Stage, string> = {
      worked: "Teach me with a worked example from my material.",
      faded: "Give me a faded example to complete.",
      solo: "Give me a problem to solve on my own.",
    };
    send(prompts[s], s);
  }

  async function summarize() {
    setSummarizing(true);
    setError("");
    try {
      setSummary(await postJson<SessionSummary>(`/api/sets/${setId}/summary`, { thread: "main" }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSummarizing(false);
    }
  }

  return (
    <>
      <PageHead title="Ask the tutor" sub="It explains, then has you try. When you are stuck it gives a hint, then a step.">
        <select value={level} onChange={(e) => setLevel(e.target.value)} aria-label="Explanation level">
          {LEVELS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        {msgs.length >= 2 && <button disabled={summarizing} onClick={summarize}>{summarizing && <span className="spinner" />} Wrap up</button>}
      </PageHead>
      <div className="read stack">
        {!hasSources && <NeedSources setId={setId} what="The tutor teaches" />}
        {hasSources && (
          <div className="row">
            <div className="segmented" role="group" aria-label="Lesson stage">
              <button aria-pressed={lesson === null} disabled={busy} onClick={() => setLesson(null)}>Just chat</button>
              {STAGES.map(([s, label]) => (
                <button key={s} aria-pressed={lesson === s} disabled={busy} onClick={() => startStage(s)}>{label}</button>
              ))}
            </div>
          </div>
        )}
        {summary && <SummaryCard s={summary} onClose={() => setSummary(null)} />}
        <div className="chat">
          {msgs.length === 0 && hasSources && (
            <p className="muted">
              Ask anything about this subject, paste a problem you are stuck on, or start a lesson above: first the tutor shows you one, then
              you finish one, then you do one alone.
            </p>
          )}
          {msgs.map((m, i) => (
            <div key={i} className={`msg ${m.role}`}>
              {m.role === "assistant" ? (m.content ? <Md text={m.content} /> : <span className="muted"><span className="spinner" /> Thinking…</span>) : m.content}
            </div>
          ))}
        </div>
        {/* Read out once, when it is finished: word by word would never let the student listen. */}
        <p className="sr-only" role="status">{busy ? "The tutor is answering." : msgs.length > initial.length && msgs.at(-1)?.role === "assistant" ? msgs.at(-1)!.content : ""}</p>
        {error && <p className="notice bad small" role="alert">{error} <Link href="/settings">Settings</Link></p>}
        <div className="composer">
          {msgs.length > 0 && (
            <div className="row small" style={{ marginBottom: 6 }}>
              <button className="ghost" disabled={busy} onClick={() => send("I'm stuck — give me a hint.")}>Give me a hint</button>
              <button className="ghost" disabled={busy} onClick={() => send("Show me the next step.")}>Show the next step</button>
              <button className="ghost" disabled={busy} onClick={() => send("Let's do a new problem.")}>New problem</button>
            </div>
          )}
          <form onSubmit={(e) => { e.preventDefault(); send(input); }}>
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input); } }}
              placeholder="Your answer or question"
              aria-label="Your answer or question"
              title="Enter sends, Shift+Enter starts a new line"
              rows={2}
            />
            {busy ? <button type="button" onClick={() => abort.current?.abort()}>Stop</button> : <button className="primary" disabled={!input.trim()}>Send</button>}
          </form>
        </div>
        <div ref={end} />
      </div>
    </>
  );
}
