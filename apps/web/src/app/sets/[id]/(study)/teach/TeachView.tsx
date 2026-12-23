"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Cite } from "@/components/Cite";
import { Dictate } from "@/components/Dictate";
import { Md } from "@/components/Md";
import { NeedSources, PageHead } from "@/components/PageHead";
import { postJson } from "@/lib/client";
import type { PointStatus, TeachReport, TeachSession } from "@/lib/tutor/teach";

type Msg = { role: string; content: string };
type Session = TeachSession & { messages: Msg[] };

const STATUS: Record<PointStatus, [string, string]> = {
  clear: ["Clear", "ok"],
  partly: ["Partly", "warn"],
  missing: ["Left out", "warn"],
  wrong: ["Not right", "bad"],
};

export function TeachView({ setId, topics, initialTopic, initial, hasSources, stt }: {
  setId: string;
  topics: string[];
  initialTopic: string;
  initial: Session | null;
  hasSources: boolean;
  stt: boolean;
}) {
  const [topic, setTopic] = useState(initialTopic);
  const [session, setSession] = useState<TeachSession | null>(initial);
  const [msgs, setMsgs] = useState<Msg[]>(initial?.messages ?? []);
  const [report, setReport] = useState<TeachReport | null>(initial?.report ?? null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState<"" | "reply" | "report">("");
  const [error, setError] = useState("");
  const end = useRef<HTMLDivElement>(null);

  const opened = useRef(false);
  useEffect(() => {
    // A saved explanation opens at the top; only new messages scroll into view.
    if (!opened.current) {
      opened.current = true;
      return;
    }
    if (msgs.length || report) end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [msgs, report]);

  async function begin(t: string) {
    if (!t.trim()) return;
    setError("");
    try {
      setSession(await postJson<TeachSession>(`/api/sets/${setId}/teach`, { action: "start", topic: t }));
      setMsgs([]);
      setReport(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function say() {
    const text = input.trim();
    if (!text || busy) return;
    setBusy("reply");
    setError("");
    setInput("");
    setMsgs((m) => [...m, { role: "user", content: text }, { role: "assistant", content: "" }]);
    try {
      const res = await fetch(`/api/sets/${setId}/teach`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "say", message: text }) });
      if (!res.ok || !res.body) throw new Error((await res.json().catch(() => ({}))).error ?? "Dev could not answer.");
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        setMsgs((m) => [...m.slice(0, -1), { role: "assistant", content: m[m.length - 1].content + value }]);
      }
    } catch (e) {
      setError((e as Error).message);
      setMsgs((m) => m.slice(0, -2));
      setInput(text);
    } finally {
      setBusy("");
    }
  }

  async function finish() {
    setBusy("report");
    setError("");
    try {
      setReport(await postJson<TeachReport>(`/api/sets/${setId}/teach`, { action: "report" }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  const explained = msgs.some((m) => m.role === "user");

  return (
    <>
      <PageHead title="Teach it back" sub="Explain a topic to Dev, a classmate who missed the lecture. If Dev gets it, you know it.">
        {session && <button disabled={busy !== ""} onClick={() => { setSession(null); setTopic(""); }}>Another topic</button>}
      </PageHead>
      <div className="read stack">
        {!hasSources && <NeedSources setId={setId} what="Your explanation is checked" />}
        {hasSources && !session && (
          <form className="card stack" onSubmit={(e) => { e.preventDefault(); void begin(topic); }}>
            <div>
              <label htmlFor="teach-topic">What will you explain?</label>
              <input id="teach-topic" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder={topics[0] ? `e.g. ${topics[0]}` : "e.g. Kirchhoff's laws"} />
            </div>
            {topics.length > 0 && <div className="row">{topics.map((t) => <button key={t} type="button" className="chip" onClick={() => void begin(t)}>{t}</button>)}</div>}
            <button className="primary" disabled={!topic.trim()}>Start explaining</button>
          </form>
        )}
        {error && <p className="notice bad small" role="alert">{error}</p>}
        {session && (
          <>
            <div className="chat">
              <div className="msg assistant"><b className="dev">Dev</b><p>I missed the class on {session.topic}. Can you explain it to me from the start?</p></div>
              {msgs.map((m, i) => (
                <div key={i} className={`msg ${m.role}`}>
                  {m.role === "assistant" ? <><b className="dev">Dev</b>{m.content ? <Md text={m.content} /> : <span className="muted"><span className="spinner" /> Thinking about it…</span>}</> : m.content}
                </div>
              ))}
            </div>
            {report ? (
              <section className="card stack">
                <h2>How your explanation did</h2>
                <ul className="lines">
                  {report.points.map((p, i) => (
                    <li key={i} className="stack tight">
                      <div className="row top between">
                        <b className="grow"><Md text={p.point} inline /></b>
                        <span className={`badge ${STATUS[p.status][1]}`}>{STATUS[p.status][0]}</span>
                      </div>
                      <Md text={p.note} />
                      <Cite c={p.citation} />
                    </li>
                  ))}
                </ul>
                <Md text={report.next} />
                <div className="row">
                  <button className="primary" onClick={() => void begin(session.topic)}>Explain it again</button>
                  <Link className="btn" href={`/sets/${setId}/live?topic=${encodeURIComponent(session.topic)}`}>Go over it with the live tutor</Link>
                </div>
                {report.cardsAdded > 0 && <p className="small muted">{report.cardsAdded} flashcard{report.cardsAdded === 1 ? "" : "s"} added for what was missing.</p>}
              </section>
            ) : (
              <div className="composer">
                <form onSubmit={(e) => { e.preventDefault(); void say(); }}>
                  <textarea
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void say(); } }}
                    placeholder="Explain it in your own words, without looking at your notes"
                    aria-label="Your explanation"
                    title="Enter sends, Shift+Enter starts a new line"
                    rows={3}
                  />
                  <button className="primary" disabled={!input.trim() || busy !== ""}>Send</button>
                </form>
                <div className="row" style={{ marginTop: 10 }}>
                  <Dictate local={stt} disabled={busy !== ""} onText={(t) => setInput((v) => (v ? `${v} ${t}` : t))} />
                  {explained && <button disabled={busy !== ""} onClick={() => void finish()}>{busy === "report" && <span className="spinner" />} {busy === "report" ? "Checking against your material…" : "Finish and check it"}</button>}
                </div>
              </div>
            )}
          </>
        )}
        <div ref={end} />
      </div>
    </>
  );
}
