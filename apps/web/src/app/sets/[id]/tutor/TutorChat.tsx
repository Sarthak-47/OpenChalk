"use client";

import { useEffect, useRef, useState } from "react";
import { Md } from "@/components/Md";
import { SummaryCard } from "@/components/Summary";
import { postJson } from "@/lib/client";
import type { SessionSummary } from "@/lib/tutor/session";

type Msg = { role: string; content: string };
type Stage = "worked" | "faded" | "solo";
const STAGES: [Stage, string][] = [["worked", "1 · Worked example"], ["faded", "2 · Faded example"], ["solo", "3 · On your own"]];
const LEVELS = [["", "Normal"], ["missed", "I missed class"], ["exam", "Exam depth"]] as const;

export function TutorChat({ setId, initial, hasSources }: { setId: string; initial: Msg[]; hasSources: boolean }) {
  const [msgs, setMsgs] = useState<Msg[]>(initial);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [lesson, setLesson] = useState<Stage | null>(null);
  const [level, setLevel] = useState("");
  const [summary, setSummary] = useState<SessionSummary | null>(null);
  const [summarizing, setSummarizing] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => end.current?.scrollIntoView({ behavior: "smooth", block: "end" }), [msgs]);

  async function send(text: string, stage = lesson) {
    if (!text.trim() || busy) return;
    setBusy(true);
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
      if ((e as Error).name !== "AbortError") setMsgs((m) => [...m.slice(0, -1), { role: "assistant", content: `⚠️ ${(e as Error).message}` }]);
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
    try {
      setSummary(await postJson<SessionSummary>(`/api/sets/${setId}/summary`, { thread: "main" }));
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setSummarizing(false);
    }
  }

  return (
    <div className="stack" style={{ maxWidth: 860 }}>
      <div className="row small">
        <span className="muted">Lesson:</span>
        {STAGES.map(([s, label]) => (
          <button key={s} className={lesson === s ? "primary" : ""} disabled={busy || !hasSources} onClick={() => startStage(s)}>{label}</button>
        ))}
        {lesson && <button className="ghost" onClick={() => setLesson(null)}>Free chat</button>}
        <span className="spacer" />
        <select value={level} onChange={(e) => setLevel(e.target.value)} style={{ width: "auto" }} aria-label="Explanation level">
          {LEVELS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <button disabled={summarizing || msgs.length < 2} onClick={summarize}>{summarizing && <span className="spinner" />} Wrap up</button>
      </div>
      {summary && <SummaryCard s={summary} onClose={() => setSummary(null)} />}
      {!hasSources && <p className="notice warn small">Add material on the Sources tab so the tutor can teach from your notes.</p>}
      <div className="chat">
        {msgs.length === 0 && (
          <div className="empty">
            Ask anything about this set, paste a problem you are stuck on, or start a lesson. The tutor will make you try first, then give hints
            — that is what makes it stick.
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={`msg ${m.role}`}>
            {m.role === "assistant" ? (m.content ? <Md text={m.content} /> : <span className="spinner" />) : <div style={{ whiteSpace: "pre-wrap" }}>{m.content}</div>}
          </div>
        ))}
        <div ref={end} />
      </div>
      <form className="composer" onSubmit={(e) => { e.preventDefault(); send(input); }}>
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input); } }}
          placeholder="Your answer or question… (Enter to send, Shift+Enter for a new line)"
          rows={2}
        />
        {busy ? <button type="button" onClick={() => abort.current?.abort()}>Stop</button> : <button className="primary" disabled={!input.trim()}>Send</button>}
      </form>
      <div className="row small">
        <button className="ghost" disabled={busy} onClick={() => send("I'm stuck — give me a hint.")}>Hint</button>
        <button className="ghost" disabled={busy} onClick={() => send("Show me the next step.")}>Next step</button>
        <button className="ghost" disabled={busy} onClick={() => send("Let's do a new problem.")}>New problem</button>
      </div>
    </div>
  );
}
