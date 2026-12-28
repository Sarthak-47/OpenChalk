"use client";

import { WEBSITE } from "@/lib/edition";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Board, useBoard } from "@/components/board/Board";
import { InkLayer, inkToPng } from "@/components/board/InkLayer";
import { Icon } from "@/components/Icon";
import { Md } from "@/components/Md";
import { SummaryCard } from "@/components/Summary";
import { TopBar } from "@/components/TopBar";
import { postJson } from "@/lib/client";
import { useDesktop } from "@/lib/desktop";
import { DEMO } from "@/lib/live/demo";
import { browserSttAvailable, listenOnce, Mic } from "@/lib/live/mic";
import { LivePlayer } from "@/lib/live/player";
import { BrowserSpeaker, EngineSpeaker, listVoices, SilentSpeaker, splitWords, type Speaker, unlockSpeech } from "@/lib/live/speaker";
import { useLocal } from "@/lib/useLocal";
import type { Mode } from "@/lib/tutor/policy";
import type { SessionSummary } from "@/lib/tutor/session";
import type { BoardEvent } from "@/lib/whiteboard/events";
import { describeDraw, inkMessage, readInk } from "@/lib/whiteboard/ink";

const noSubscribe = () => () => {};
/** How long a student may pause, after the microphone hears silence, before the answer is sent. */
const GO_ON_MS = 800;

type Phase = "idle" | "thinking" | "speaking" | "listening";

/** What pressing the talk button (or Space) does right now. */
const PHASE_BUTTON: Record<Phase, string> = {
  idle: "Talk",
  thinking: "Interrupt",
  speaking: "Interrupt",
  listening: "Listening",
};

const MODE_NAMES: Record<Mode, string> = {
  guided: "Teach me, with questions as we go",
  explain: "Just explain it",
  quiz: "Quiz me",
};

/** What the tutor made of the answer. Said in words, not only by colour. */
const VERDICT_WORDS: Record<string, string> = { right: "That's right.", ahead: "Right, and a step ahead.", partly: "Partly right.", wrong: "Not quite." };

interface Props {
  setId: string;
  title: string;
  /** Topics to suggest, weakest first. */
  topics: string[];
  initialTopic: string;
  /** A chat to go on with. */
  chat?: { thread: string; title: string };
  hasSources: boolean;
  engine: { stt: boolean; tts: boolean };
}

export function LiveTutor({ setId, title, topics, initialTopic, chat, hasSources, engine }: Props) {
  const { api, items, marks, ink, inkApi, pages } = useBoard();
  const app = useDesktop();
  const [mode, setMode] = useLocal<Mode>("openchalk:live:mode", "guided");
  const [verdict, setVerdict] = useState("");
  const [plan, setPlan] = useState<{ goal: string; steps: string[] } | null>(null);
  const [pen, setPen] = useState(false);
  const [read, setRead] = useState("");
  const [phase, setPhaseState] = useState<Phase>("idle");
  const [caption, setCaption] = useState<{ text: string; word: number }>({ text: "", word: -1 });
  const [heard, setHeard] = useState("");
  const [prompt, setPrompt] = useState("");
  const [typed, setTyped] = useState("");
  const [topic, setTopic] = useState(initialTopic);
  const [error, setError] = useState("");
  const [started, setStarted] = useState(false);
  const [micOk, setMicOk] = useState<boolean | null>(null);
  const [muted, setMuted] = useState(false);
  const [autoBarge, setAutoBarge] = useState(false);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [voice, setVoice] = useState<string>("");
  const [turns, setTurns] = useState<string[]>([]);
  const [summary, setSummary] = useState<SessionSummary | null>(null);
  const [summarizing, setSummarizing] = useState(false);
  // Known only in the browser; the server renders "none".
  const browserStt = useSyncExternalStore(noSubscribe, browserSttAvailable, () => false);
  const sttMode = engine.stt ? "local" : browserStt ? "browser" : "none";

  /** Each lesson is its own conversation, so old topics stay out of it and of its summary. */
  const thread = useRef("live");
  /** Counts what the student says, so that words that go on after a pause replace the first half. */
  const utterance = useRef(0);
  const phaseRef = useRef<Phase>("idle");
  const player = useRef<LivePlayer | null>(null);
  const fetchAbort = useRef<AbortController | null>(null);
  const mic = useRef<Mic | null>(null);
  const listen = useRef<{ stop: () => void } | null>(null);
  const interrupted = useRef<string>("");
  const inputRef = useRef<HTMLInputElement>(null);
  const settings = useRef({ muted, voice, autoBarge });
  settings.current = { muted, voice, autoBarge };

  const setPhase = useCallback((p: Phase) => {
    phaseRef.current = p;
    setPhaseState(p);
    if (mic.current) mic.current.sensitivity = p === "speaking" ? "guarded" : "normal";
  }, []);

  useEffect(() => {
    const load = () => setVoices(listVoices());
    load();
    if (typeof speechSynthesis !== "undefined") speechSynthesis.onvoiceschanged = load;
    return () => {
      player.current?.stop();
      fetchAbort.current?.abort();
      mic.current?.stop();
      listen.current?.stop();
    };
  }, []);

  const makeSpeaker = (): Speaker => {
    if (settings.current.muted) return new SilentSpeaker();
    if (engine.tts) return new EngineSpeaker();
    return new BrowserSpeaker(settings.current.voice || null);
  };

  const stopListening = () => {
    listen.current?.stop();
    listen.current = null;
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const beginListening = () => {
    setHeard("");
    const detector = engine.stt && mic.current; // it records the next utterance by itself
    if (!detector && !browserSttAvailable()) {
      setPhase("idle");
      inputRef.current?.focus();
      return;
    }
    setPhase("listening");
    if (detector) return;
    stopListening();
    const h = listenOnce(setHeard, setError);
    listen.current = h;
    h.done.then((text) => {
      if (listen.current !== h) return;
      listen.current = null;
      if (text) void ask(text);
      else if (phaseRef.current === "listening") setPhase("idle");
    });
  };

  const newPlayer = () =>
    new LivePlayer(api, makeSpeaker(), {
      onCaption: (text, word) => setCaption({ text, word }),
      onAwait: (p) => {
        setPrompt(p);
        beginListening();
      },
      onIdle: () => {
        if (phaseRef.current === "speaking" || phaseRef.current === "thinking") setPhase("idle");
      },
    });

  /** Turn new chalk marks into words. The tutor gets one ordinary message. */
  async function withInk(said: string, signal: AbortSignal): Promise<string> {
    const strokes = inkApi.pending();
    if (strokes.length === 0) return said;
    const seen = readInk(strokes, inkApi.items());
    let written = "";
    if (seen.writing.length) {
      const res = await fetch(`/api/sets/${setId}/ink`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ image: inkToPng(seen.writing) }), signal });
      const out = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
      if (!res.ok) throw new Error(out.error ?? "Could not read your handwriting. Type it instead.");
      written = out.text ?? "";
    }
    inkApi.markSent();
    const message = inkMessage(seen, written, said);
    setRead([...seen.marks.map((m) => `You ${m}.`), written && `You wrote: ${written}`].filter(Boolean).join(" "));
    return message;
  }

  async function ask(said: string) {
    stopListening();
    player.current?.stop();
    fetchAbort.current?.abort();
    pages.go(pages.count - 1);
    setVerdict("");
    setError("");
    setPrompt("");
    setHeard("");
    setRead("");
    const p = newPlayer();
    player.current = p;
    const ctl = new AbortController();
    fetchAbort.current = ctl;
    setPhase("thinking");
    const cut = interrupted.current;
    interrupted.current = "";
    try {
      const message = await withInk(said, ctl.signal);
      setTurns((t) => [...t, message]);
      const res = await fetch(`/api/sets/${setId}/live`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ thread: thread.current, message, interrupted: cut || undefined, topic: topic.trim() || undefined, mode, board: inkApi.items().map((i) => `${i.id} = ${i.what}`) }),
        signal: ctl.signal,
      });
      if (!res.ok || !res.body) throw new Error((await res.json().catch(() => ({}))).error ?? "The tutor could not start.");
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += value;
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const msg = JSON.parse(line) as { type: string; event?: BoardEvent; error?: string; verdict?: string; goal?: string; steps?: string[] };
          if (msg.type === "event" && msg.event) {
            if (phaseRef.current === "thinking") setPhase("speaking");
            p.push(msg.event);
          } else if (msg.type === "verdict") setVerdict(msg.verdict ?? "");
          else if (msg.type === "plan" && msg.steps) setPlan({ goal: msg.goal ?? "", steps: msg.steps });
          else if (msg.type === "error") throw new Error(msg.error);
        }
      }
      p.end();
    } catch (e) {
      if ((e as Error).name !== "AbortError") {
        setError((e as Error).message);
        setPhase("idle");
        if (said && turns.length > 0) setTyped((t) => t || said);
      }
    }
  }

  const interrupt = useCallback(() => {
    if (phaseRef.current !== "speaking" && phaseRef.current !== "thinking") return;
    interrupted.current = player.current?.stop() ?? "";
    fetchAbort.current?.abort();
    beginListening();
  }, [beginListening]);

  async function transcribe(wav: Blob) {
    const mine = ++utterance.current;
    const ended = performance.now();
    setHeard("…");
    const res = await fetch("/api/engine/stt", { method: "POST", headers: { "content-type": "audio/wav" }, body: wav }).catch(() => null);
    const text = res?.ok ? ((await res.json()) as { text: string }).text.trim() : "";
    if (utterance.current !== mine) return;
    // A moment to go on after a pause; writing the words down took most of it.
    if (text) setHeard(text);
    await new Promise((r) => setTimeout(r, Math.max(0, GO_ON_MS - (performance.now() - ended))));
    if (utterance.current !== mine || phaseRef.current !== "listening") return;
    if (text) void ask(text);
    else if (phaseRef.current === "listening") setHeard("");
  }

  async function startMic() {
    if (mic.current) return;
    const m = new Mic({
      onSpeechStart: () => {
        utterance.current++;
        if (phaseRef.current === "speaking" && settings.current.autoBarge) interrupt();
      },
      onSpeechEnd: (wav) => {
        if (engine.stt && phaseRef.current === "listening") void transcribe(wav);
      },
    });
    m.joinWithin = GO_ON_MS;
    try {
      await m.start();
      mic.current = m;
      setMicOk(true);
    } catch {
      setMicOk(false);
    }
  }

  async function start(demo = false) {
    unlockSpeech();
    thread.current = chat && !demo ? chat.thread : `live:${Date.now()}`;
    setStarted(true);
    if (demo) return playDemo();
    // The lesson starts while the browser is still asking about the microphone.
    void startMic();
    if (chat && !topic.trim()) return void ask("Let us go on from where we were.");
    void ask(topic.trim() ? `${mode === "quiz" ? "Quiz me on" : "Teach me"}: ${topic.trim()}` : "Start the lesson: teach me the most important idea in my material, step by step.");
  }

  function playDemo() {
    player.current?.stop();
    fetchAbort.current?.abort();
    const p = newPlayer();
    player.current = p;
    setPhase("speaking");
    let i = 0;
    // Feed events gradually, as a model would stream them.
    const feed = () => {
      if (player.current !== p) return;
      if (i < DEMO.length) {
        p.push(DEMO[i++] as BoardEvent);
        setTimeout(feed, 120);
      } else p.end();
    };
    feed();
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space" || (e.target as HTMLElement)?.closest("input, textarea, select, button")) return;
      e.preventDefault();
      if (phaseRef.current === "speaking" || phaseRef.current === "thinking") interrupt();
      else if (started && phaseRef.current === "idle") beginListening();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [interrupt, beginListening, started]);

  async function wrapUp() {
    setSummarizing(true);
    try {
      setSummary(await postJson<SessionSummary>(`/api/sets/${setId}/summary`, { thread: thread.current }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSummarizing(false);
    }
  }

  const words = splitWords(caption.text);
  const inkWaiting = ink.some((s) => !s.sent);
  const busyTurn = phase === "speaking" || phase === "thinking";

  return (
    <main className="live" id="main">
      <TopBar set={{ id: setId, title }} title={chat?.title ?? "Live lesson"} heading={false}>
          {started && (
            <>
              <button className="ghost" onClick={() => api.clear()}><span>Wipe<span className="label"> the board</span></span></button>
              {plan && (
                <details className="menu">
                  <summary className="btn ghost">Plan</summary>
                  <div className="menu-body stack small">
                    <p><strong>{plan.goal}</strong></p>
                    <ol>{plan.steps.map((s, i) => <li key={i}><Md text={s} inline /></li>)}</ol>
                  </div>
                </details>
              )}
              {turns.length > 0 && <button disabled={summarizing} onClick={wrapUp}>{summarizing && <span className="spinner" />} Wrap up</button>}
            </>
          )}
          <details className="menu">
            <summary className="btn ghost" aria-label="Lesson and voice settings"><Icon name="voice" /> <span className="label">Options</span></summary>
            <div className="menu-body stack small">
              <label htmlFor="live-mode">How the tutor teaches</label>
              <select id="live-mode" value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
                {(Object.keys(MODE_NAMES) as Mode[]).map((m) => <option key={m} value={m}>{MODE_NAMES[m]}</option>)}
              </select>
              <label className="check"><input type="checkbox" checked={muted} onChange={(e) => setMuted(e.target.checked)} /> Mute, captions only</label>
              <label className="check"><input type="checkbox" checked={autoBarge} onChange={(e) => setAutoBarge(e.target.checked)} /> Interrupt by speaking (use headphones)</label>
              {!engine.tts && voices.length > 0 && (
                <select value={voice} onChange={(e) => setVoice(e.target.value)} aria-label="Voice">
                  <option value="">Default voice</option>
                  {voices.map((v) => <option key={v.name} value={v.name}>{v.name}</option>)}
                </select>
              )}
              <p className="muted">
                Speaking with {engine.tts ? "the local Kokoro voice" : "your browser's voices"}. Listening {sttMode === "local" ? "on this computer, private" : sttMode === "browser" ? "with your browser's speech recognition" : "is off: type instead"}.
              </p>
              {app && !engine.stt && <p><Link href="/settings#voice">Get the voice</Link> to talk to the tutor and hear a more natural one.</p>}
              {sttMode === "browser" && <p className="muted">Browser speech recognition may send audio to your browser maker&apos;s servers. {WEBSITE ? "Run from source with its voice engine, OpenChalk can listen on your own computer instead." : "Run the OpenChalk engine to keep listening on this computer."}</p>}
            </div>
          </details>
      </TopBar>

      <div className="live-stage">
        {started ? (
          <>
            <div className="board-view">
              <Board items={items} marks={marks} />
              <InkLayer strokes={ink} active={pen && pages.live} onStart={interrupt} onStroke={inkApi.add} />
            </div>
            <ol className="sr-only" aria-label="On the board">
              {items.filter((i) => i.draw.shape !== "arrow").map((i) => <li key={i.id}>{describeDraw(i.draw)}</li>)}
            </ol>
            {pages.count > 1 && (
              <nav className="pages" aria-label="Boards">
                <button className="ghost" disabled={pages.at === 0} onClick={() => pages.go(pages.at - 1)}>Previous</button>
                <span className="nums small">Board {pages.at + 1} of {pages.count}</span>
                <button className="ghost" disabled={pages.at >= pages.count - 1} onClick={() => pages.go(pages.at + 1)}>Next</button>
              </nav>
            )}
          </>
        ) : (
          <form className="live-start stack" onSubmit={(e) => { e.preventDefault(); if (hasSources || chat) void start(false); }}>
            <h1>{chat ? `Go on with “${chat.title}”` : "What do you want to work through?"}</h1>
            <input placeholder={chat ? "Leave empty to go on from where you were" : topics[0] ? `e.g. ${topics[0]}` : "Leave empty and the tutor picks"} value={topic} onChange={(e) => setTopic(e.target.value)} disabled={!hasSources && !chat} aria-label="Topic" />
            {topics.length > 0 && (
              <div className="row">
                {topics.map((t) => <button key={t} type="button" className="chip" onClick={() => setTopic(t)}>{t}</button>)}
              </div>
            )}
            <div className="row" role="radiogroup" aria-label="How the tutor teaches">
              {(Object.keys(MODE_NAMES) as Mode[]).map((m) => (
                <label key={m} className="check"><input type="radio" name="mode" checked={mode === m} onChange={() => setMode(m)} /> {MODE_NAMES[m]}</label>
              ))}
            </div>
            <div className="row">
              <button className="primary" disabled={!hasSources && !chat}><Icon name="play" /> Start the lesson</button>
              <button type="button" onClick={() => start(true)}>Watch a 30-second demo</button>
            </div>
            {!hasSources && !chat && <p className="muted">The tutor teaches from your material. <Link href={`/sets/${setId}/sources`}>Add some</Link> to start a lesson; the demo works now.</p>}
          </form>
        )}
        {summary && <div className="live-summary"><SummaryCard s={summary} onClose={() => setSummary(null)} /></div>}
      </div>

      {started && (
        <div className="tray">
          <p className="swipe small muted">Swipe the board to see the rest of it.</p>
          <p className="cap" aria-live="polite">
            {phase === "thinking" && !caption.text ? <span className="muted"><span className="spinner" /> Thinking about where to start…</span> : null}
            {VERDICT_WORDS[verdict] && <strong className={`verdict ${verdict}`}>{VERDICT_WORDS[verdict]} </strong>}
            {words.map((w, i) => <span key={i} className={i <= caption.word ? "" : "later"}>{w} </span>)}
          </p>
          {prompt && <p className="turn">Your turn: <Md text={prompt.includes("$") ? prompt : prompt.replace(/\b([A-Za-z])_(\w{1,3})\b/g, "$$$1_{$2}$$")} inline /></p>}
          {read && <p className="small ink-text">{read}</p>}
          {/* Always there while drawing: a line that comes and goes would move the board under the chalk. */}
          {pen && <p className="small muted">Circle or underline what you mean, or write your answer on the board.</p>}
          {error && <p className="notice bad small" role="alert">{error} {/reach|key|model/i.test(error) && <Link href="/settings">Open Settings</Link>}</p>}
          {micOk === false && <p className="small muted">The microphone is blocked, so type your answers. Allow it in the browser&apos;s address bar to talk.</p>}
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              if (typed.trim() || inkWaiting) {
                if (phaseRef.current === "speaking") interrupted.current = player.current?.stop() ?? "";
                void ask(typed.trim());
                setTyped("");
              }
            }}
          >
            {(sttMode !== "none" || busyTurn) && <button
              type="button"
              className={`mic ${phase === "listening" ? "on" : ""}`}
              onClick={() => (busyTurn ? interrupt() : phase === "listening" ? (stopListening(), setPhase("idle")) : beginListening())}
              title="Space does the same"
            >
              <Icon name={busyTurn ? "hand" : "mic"} /> {PHASE_BUTTON[phase]}
            </button>}
            <button type="button" className="pen" aria-pressed={pen} onClick={() => setPen(!pen)}><Icon name="solve" /> {pen ? "Chalk down" : "Use the chalk"}</button>
            {inkWaiting && <button type="button" className="ghost" onClick={inkApi.undo}>Undo</button>}
            <input ref={inputRef} className="grow" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={heard || (sttMode === "none" ? "Type your answer or question" : "Or type your answer or question")} aria-label="Your answer or question" />
            <button className="primary" disabled={!typed.trim() && !inkWaiting}>{inkWaiting ? "Show the tutor" : "Send"}</button>
            {prompt && !typed.trim() && !inkWaiting && !busyTurn && turns.length > 0 && <button type="button" onClick={() => void ask("Go on")}>Go on</button>}
            {turns.length === 0 && phase === "idle" && <button type="button" onClick={() => playDemo()}>Watch again</button>}
          </form>
        </div>
      )}
    </main>
  );
}
