"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Composer } from "@/components/Composer";
import { Icon } from "@/components/Icon";
import { SummaryCard } from "@/components/Summary";
import { toast } from "@/components/Toast";
import { TopBar } from "@/components/TopBar";
import { plainProblem, postJson } from "@/lib/client";
import { unlockSpeech } from "@/lib/live/speaker";
import type { Mode } from "@/lib/tutor/policy";
import type { SessionSummary } from "@/lib/tutor/session";
import type { Turn } from "@/lib/tutor/turns";
import { refreshChats } from "@/lib/useChats";
import { useLocal } from "@/lib/useLocal";
import type { BoardEvent } from "@/lib/whiteboard/events";
import { Answer, type ShownTurn } from "./Answer";

type Stage = "worked" | "faded" | "solo";
export const STAGES: [Stage, string, string][] = [
  ["worked", "Show me one", "Teach me with a worked example from my material."],
  ["faded", "Finish one with me", "Give me a faded example to complete."],
  ["solo", "Give me one to do alone", "Give me a problem to solve on my own."],
];
const LEVELS = [["", "At a normal pace"], ["missed", "As if I missed the class"], ["exam", "In exam depth"]] as const;
const MODES: [Mode, string][] = [["guided", "Teach me, with questions as we go"], ["explain", "Just explain it"], ["quiz", "Quiz me"]];

export interface ChatProps {
  setId: string;
  subject: string;
  thread: string;
  title: string;
  /** The first question, when it has not been asked yet. */
  ask?: string;
  initial: Turn[];
  engine: { stt: boolean; tts: boolean };
}

/** Everything one chat can do, shared by the pages that have a conversation in them. */
export function useChat({ setId, thread, initial, write }: { setId: string; thread: string; initial: Turn[]; /** Answers in writing, not on the board. */ write: boolean }) {
  const [turns, setTurns] = useState<ShownTurn[]>(initial);
  const [draft, setDraft] = useState("");
  const [mode, setMode] = useLocal<Mode>("openchalk:live:mode", "guided");
  const [level, setLevel] = useLocal("openchalk:level", "");
  const abort = useRef<AbortController | null>(null);
  /** Stops the answer being drawn, and says how far it got. */
  const cut = useRef<(() => string) | null>(null);
  const interrupted = useRef("");
  const lesson = useRef<Stage | undefined>(undefined);
  const last = turns.at(-1);
  const busy = Boolean(last?.live);

  useEffect(() => () => abort.current?.abort(), []);

  async function ask(message: string, opts: { again?: boolean; stage?: Stage; about?: string; page?: number } = {}) {
    if (!message.trim() || busy) return;
    const inWriting = write || Boolean(opts.stage);
    if (opts.stage) lesson.current = opts.stage;
    const cutAt = cut.current?.() ?? "";
    cut.current = null;
    const id = (opts.again ? (last?.id ?? 0) - 1 : (last?.id ?? 0)) + 1;
    const patch = (f: (t: ShownTurn) => ShownTurn) => setTurns((ts) => ts.map((t) => (t.id === id ? f(t) : t)));
    const fresh: ShownTurn = { id, user: message, live: true, ...(inWriting ? { text: "" } : { events: [] }) };
    setTurns((ts) => [...ts.filter((t) => t.id !== id), fresh]);
    setDraft("");
    const ctl = new AbortController();
    abort.current = ctl;
    try {
      const res = await fetch(`/api/sets/${setId}/${inWriting ? "tutor" : "live"}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(inWriting ? { thread, message, lesson: opts.stage ?? (write ? lesson.current : undefined), level: level || undefined, about: opts.about, page: opts.page } : { thread, message, mode, about: opts.about, interrupted: (cutAt || interrupted.current).slice(-4000) || undefined }),
        signal: ctl.signal,
      });
      interrupted.current = "";
      if (!res.ok || !res.body) throw new Error((await res.json().catch(() => ({}))).error ?? "The tutor could not answer.");
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        if (inWriting) {
          patch((t) => ({ ...t, text: (t.text ?? "") + value }));
          continue;
        }
        buf += value;
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";
        const got: BoardEvent[] = [];
        for (const line of lines) {
          if (!line.trim()) continue;
          const m = JSON.parse(line) as { type: string; event?: BoardEvent; verdict?: string; error?: string };
          if (m.type === "event" && m.event) got.push(m.event);
          else if (m.type === "verdict") patch((t) => ({ ...t, verdict: m.verdict }));
          else if (m.type === "error") throw new Error(m.error);
        }
        if (got.length) patch((t) => ({ ...t, events: [...(t.events ?? []), ...got] }));
      }
      patch((t) => ({ ...t, live: false }));
      void refreshChats();
    } catch (e) {
      const stopped = (e as Error).name === "AbortError";
      patch((t) => ({ ...t, live: false, error: stopped ? undefined : plainProblem(e), ...(!t.text && !t.events?.length && { text: undefined, events: undefined }) }));
    }
  }

  function stop() {
    interrupted.current = cut.current?.() ?? "";
    abort.current?.abort();
  }

  return { turns, busy, ask, stop, cut, draft, mode, setMode, level, setLevel };
}

export function ChatView(props: ChatProps) {
  const { setId, subject, thread, title, engine } = props;
  const [write, setWrite] = useLocal("openchalk:write", false);
  const [voice, setVoice] = useLocal("openchalk:voice", false);
  const chat = useChat({ ...props, write });
  const { turns, busy, ask } = chat;
  const [quiet, setQuiet] = useState(true);
  const [summary, setSummary] = useState<SessionSummary | null>(null);
  const [working, setWorking] = useState("");
  const [error, setError] = useState("");
  const log = useRef<HTMLDivElement>(null);
  const last = turns.at(-1);
  const count = turns.length;
  const options = useRef<HTMLDetailsElement>(null);

  // The question comes to the top, so the board under it is in view from the first stroke.
  const seen = useRef(-1);
  useEffect(() => {
    if (!count || seen.current === count) return;
    const smooth = seen.current >= 0 && !matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (seen.current >= 0 || count > 1) log.current?.querySelector(".exchange:last-child")?.scrollIntoView({ block: "start", behavior: smooth ? "smooth" : "instant" });
    seen.current = count;
  }, [count]);

  function send(text: string, opts?: Parameters<typeof ask>[1]) {
    if (voice) unlockSpeech();
    setQuiet(false);
    if (options.current) options.current.open = false;
    void ask(text, opts);
  }

  // A chat begun on another page brings its first question along.
  useEffect(() => {
    if (!props.ask || props.initial.length) return;
    const stage = STAGES.find(([, , text]) => text === props.ask)?.[0];
    const t = setTimeout(() => send(props.ask!, { stage }), 0);
    return () => clearTimeout(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function job(name: string, run: () => Promise<void>) {
    setWorking(name);
    setError("");
    try {
      await run();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setWorking("");
    }
  }
  const wrapUp = () => job("sum", async () => setSummary(await postJson<SessionSummary>(`/api/sets/${setId}/summary`, { thread })));
  const makeCards = () => job("cards", async () => {
    const { added } = await postJson<{ added: number }>(`/api/sets/${setId}/chats/${encodeURIComponent(thread)}/cards`, {});
    toast(added ? `${added} flashcard${added === 1 ? "" : "s"} added to ${subject}` : "Nothing new to make a card of");
  });
  const answered = turns.some((t) => t.events || t.text);
  const ready = !busy && Boolean(last?.events?.length || last?.text) && (quiet || last?.text !== undefined);

  return (
    <main className="chat" id="main">
      <TopBar set={{ id: setId, title: subject }} title={title}>
        {answered && <button disabled={Boolean(working) || busy} onClick={makeCards}>{working === "cards" ? <span className="spinner" /> : <Icon name="cards" />}<span className="btn-label">Make cards</span><span className="sr-only">Make cards from this chat</span></button>}
        <Link className="btn" href={`/sets/${setId}/quiz?topic=${encodeURIComponent(title)}`}><Icon name="quiz" /><span className="btn-label">Quiz me</span></Link>
      </TopBar>
      <div className="log" ref={log}>
        {!count && !props.ask && <p className="muted">Ask your first question below.</p>}
        {turns.map((t) => (
          <div className="exchange" key={t.id} style={{ scrollMarginTop: "calc(var(--focus-h) + 66px)" }}>
            {t.user && <div className="me"><div>{t.user}</div></div>}
            {(t.live || t.events || t.text) && <Answer key={t.text !== undefined ? "text" : "board"} turn={t} voice={voice} tts={engine.tts} cut={t === last ? chat.cut : undefined} onQuiet={() => t === last && setQuiet(true)} />}
            {!t.live && (t.error || (!t.events && !t.text)) && t === last && (
              <div className={`notice small row ${t.error ? "bad" : ""}`} role={t.error ? "alert" : undefined} style={{ marginBottom: 24 }}>
                <span className="grow">{t.error ?? "This question has no answer yet."} {/reach|key|model|Ollama/i.test(t.error ?? "") && <Link href="/settings">Open Settings</Link>}</span>
                <button onClick={() => send(t.user, { again: true })}>Answer it</button>
              </div>
            )}
          </div>
        ))}
        {ready && (
          <div className="replies">
            <button onClick={() => send("Go on")}>Go on</button>
            <button onClick={() => send("I don't get it. Explain it another way.")}>Explain it another way</button>
            <button onClick={() => send("I'm stuck, give me a hint.")}>Give me a hint</button>
            <button onClick={() => send("Show me the next step.")}>Show the next step</button>
          </div>
        )}
        {error && <p className="notice bad small" role="alert" style={{ marginTop: 14 }}>{error}</p>}
        {summary && <div style={{ marginTop: 22 }}><SummaryCard s={summary} onClose={() => setSummary(null)} /></div>}
      </div>
      <div className="dock">
        <Composer
          hint={count ? "Ask a follow-up, or answer" : `Ask about ${subject}`} onSend={(t) => send(t)} busy={busy} onStop={chat.stop} stt={engine.stt} draft={chat.draft} autoFocus
          extra={
            <details className="menu up" ref={options}>
              <summary className="ib" aria-label="How to answer" title="How to answer"><Icon name="gear" /></summary>
              <div className="menu-body small">
                <div className="field">
                  <label htmlFor="how">Answers</label>
                  <select id="how" value={write ? "write" : "draw"} onChange={(e) => setWrite(e.target.value === "write")}>
                    <option value="draw">Drawn on the board</option>
                    <option value="write">In writing</option>
                  </select>
                </div>
                {write ? (
                  <div className="field">
                    <label htmlFor="level">Explain it</label>
                    <select id="level" value={chat.level} onChange={(e) => chat.setLevel(e.target.value)}>{LEVELS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                  </div>
                ) : (
                  <>
                    <div className="field">
                      <label htmlFor="mode">How the tutor teaches</label>
                      <select id="mode" value={chat.mode} onChange={(e) => chat.setMode(e.target.value as Mode)}>{MODES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                    </div>
                    <label className="check"><input type="checkbox" checked={voice} onChange={(e) => { if (e.target.checked) unlockSpeech(); setVoice(e.target.checked); }} /> Say it aloud too</label>
                  </>
                )}
                <div className="rows" style={{ margin: "12px -8px 0" }}>
                  {STAGES.map(([s, label, text]) => <button key={s} type="button" disabled={busy} style={{ padding: "8px" }} onClick={() => send(text, { stage: s })}><Icon name="solve" /> {label}</button>)}
                  <Link style={{ padding: "8px" }} href={`/sets/${setId}/live?thread=${encodeURIComponent(thread)}`}><Icon name="mic" /> Talk it through at the big board</Link>
                  {answered && <button type="button" disabled={Boolean(working)} style={{ padding: "8px" }} onClick={() => { options.current!.open = false; void wrapUp(); }}>{working === "sum" ? <span className="spinner" /> : <Icon name="check" />} Wrap up this chat</button>}
                </div>
              </div>
            </details>
          }
        />
      </div>
    </main>
  );
}
