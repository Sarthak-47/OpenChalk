"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Board, useBoard } from "@/components/board/Board";
import { SummaryCard } from "@/components/Summary";
import { postJson } from "@/lib/client";
import { DEMO } from "@/lib/live/demo";
import { browserSttAvailable, listenOnce, Mic } from "@/lib/live/mic";
import { LivePlayer } from "@/lib/live/player";
import { BrowserSpeaker, EngineSpeaker, listVoices, SilentSpeaker, splitWords, type Speaker } from "@/lib/live/speaker";
import type { SessionSummary } from "@/lib/tutor/session";
import type { BoardEvent } from "@/lib/whiteboard/events";

const noSubscribe = () => () => {};

type Phase = "idle" | "thinking" | "speaking" | "listening";

const PHASE_LABEL: Record<Phase, string> = {
  idle: "Ready",
  thinking: "Thinking…",
  speaking: "Explaining — press Space to interrupt",
  listening: "Listening…",
};

export function LiveTutor({ setId, hasSources, engine }: { setId: string; hasSources: boolean; engine: { stt: boolean; tts: boolean } }) {
  const { api, items, marks } = useBoard();
  const [phase, setPhaseState] = useState<Phase>("idle");
  const [caption, setCaption] = useState<{ text: string; word: number }>({ text: "", word: -1 });
  const [heard, setHeard] = useState("");
  const [prompt, setPrompt] = useState("");
  const [typed, setTyped] = useState("");
  const [topic, setTopic] = useState("");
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
    setPhase("listening");
    setHeard("");
    if (engine.stt && mic.current) return; // the mic's voice detector records the next utterance
    if (browserSttAvailable()) {
      stopListening();
      const h = listenOnce(setHeard);
      listen.current = h;
      h.done.then((text) => {
        if (listen.current !== h) return;
        listen.current = null;
        if (text) void ask(text);
        else if (phaseRef.current === "listening") setPhase("idle");
      });
    } else inputRef.current?.focus();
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

  async function ask(message: string) {
    stopListening();
    player.current?.stop();
    fetchAbort.current?.abort();
    setError("");
    setPrompt("");
    setHeard("");
    setTurns((t) => [...t, message]);
    const p = newPlayer();
    player.current = p;
    const ctl = new AbortController();
    fetchAbort.current = ctl;
    setPhase("thinking");
    const cut = interrupted.current;
    interrupted.current = "";
    try {
      const res = await fetch(`/api/sets/${setId}/live`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ thread: "live", message, interrupted: cut || undefined }),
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
          const msg = JSON.parse(line) as { type: string; event?: BoardEvent; error?: string };
          if (msg.type === "event" && msg.event) {
            if (phaseRef.current === "thinking") setPhase("speaking");
            p.push(msg.event);
          } else if (msg.type === "error") throw new Error(msg.error);
        }
      }
      p.end();
    } catch (e) {
      if ((e as Error).name !== "AbortError") {
        setError((e as Error).message);
        setPhase("idle");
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
    setHeard("…");
    const res = await fetch("/api/engine/stt", { method: "POST", headers: { "content-type": "audio/wav" }, body: wav }).catch(() => null);
    const text = res?.ok ? ((await res.json()) as { text: string }).text.trim() : "";
    if (text) void ask(text);
    else if (phaseRef.current === "listening") setHeard("");
  }

  async function startMic() {
    if (mic.current) return;
    const m = new Mic({
      onSpeechStart: () => {
        if (phaseRef.current === "speaking" && settings.current.autoBarge) interrupt();
      },
      onSpeechEnd: (wav) => {
        if (engine.stt && phaseRef.current === "listening") void transcribe(wav);
      },
    });
    try {
      await m.start();
      mic.current = m;
      setMicOk(true);
    } catch {
      setMicOk(false);
    }
  }

  async function start(demo = false) {
    setStarted(true);
    await startMic();
    if (demo) return playDemo();
    void ask(topic.trim() ? `Teach me: ${topic.trim()}` : "Start the lesson: teach me the most important idea in my material, step by step.");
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
      setSummary(await postJson<SessionSummary>(`/api/sets/${setId}/summary`, { thread: "live" }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSummarizing(false);
    }
  }

  const words = splitWords(caption.text);

  return (
    <div className="live">
      <div className="stack">
        <Board items={items} marks={marks} />
        <div className="caption" aria-live="polite">
          {caption.text ? (
            words.map((w, i) => (
              <span key={i} className={i <= caption.word ? "" : "spoken"}>{w} </span>
            ))
          ) : (
            <span className="muted">{started ? "" : "The tutor's words appear here as it speaks."}</span>
          )}
        </div>
        {prompt && <p className="notice"><strong>Your turn:</strong> {prompt}</p>}
        {error && <p className="notice bad">{error}</p>}
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            if (typed.trim()) {
              if (phaseRef.current === "speaking") interrupted.current = player.current?.stop() ?? "";
              void ask(typed.trim());
              setTyped("");
            }
          }}
        >
          <button
            type="button"
            className={`mic ${phase === "listening" ? "on" : ""}`}
            aria-label={phase === "listening" ? "Listening" : "Talk"}
            disabled={!started}
            onClick={() => (phase === "speaking" || phase === "thinking" ? interrupt() : phase === "listening" ? (stopListening(), setPhase("idle")) : beginListening())}
            title="Talk (Space)"
          >
            🎙
          </button>
          <input ref={inputRef} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={heard || "Or type your answer or question…"} style={{ flex: 1 }} disabled={!started} />
          <button className="primary" disabled={!started || !typed.trim()}>Send</button>
        </form>
      </div>

      <aside className="stack">
        <div className="card stack">
          <div className="row between">
            <strong>{PHASE_LABEL[phase]}</strong>
            {(phase === "thinking" || phase === "speaking") && <span className="spinner" />}
          </div>
          {!started ? (
            <>
              <input placeholder="Topic (optional), e.g. Thevenin's theorem" value={topic} onChange={(e) => setTopic(e.target.value)} />
              <button className="primary" onClick={() => start(false)} disabled={!hasSources}>Start live lesson</button>
              <button onClick={() => start(true)}>Watch a 30-second demo</button>
              {!hasSources && <p className="small muted">Add material on the Sources tab to start a lesson. The demo works now.</p>}
            </>
          ) : (
            <div className="row">
              <button onClick={() => (phase === "speaking" ? interrupt() : null)} disabled={phase !== "speaking"}>Interrupt</button>
              <button onClick={() => playDemo()}>Replay demo</button>
              <button onClick={() => api.clear()}>Clear board</button>
            </div>
          )}
          {heard && phase === "listening" && <p className="small">You: “{heard}”</p>}
        </div>

        <div className="card stack small">
          <strong>Voice</strong>
          <label className="row" style={{ fontWeight: 400 }}>
            <input type="checkbox" checked={muted} onChange={(e) => setMuted(e.target.checked)} style={{ width: "auto" }} /> Mute (captions only)
          </label>
          <label className="row" style={{ fontWeight: 400 }}>
            <input type="checkbox" checked={autoBarge} onChange={(e) => setAutoBarge(e.target.checked)} style={{ width: "auto" }} /> Interrupt by speaking (use headphones)
          </label>
          {!engine.tts && voices.length > 0 && (
            <select value={voice} onChange={(e) => setVoice(e.target.value)} aria-label="Voice">
              <option value="">Default voice</option>
              {voices.map((v) => <option key={v.name} value={v.name}>{v.name}</option>)}
            </select>
          )}
          <p className="muted">
            Speech: {engine.tts ? "local Kokoro voice" : "your browser's voices"} · Listening: {sttMode === "local" ? "local (private)" : sttMode === "browser" ? "browser speech recognition" : "typing only"}
            {micOk === false && " · microphone blocked"}
          </p>
          {sttMode === "browser" && <p className="muted">Browser speech recognition may send audio to your browser maker&apos;s servers. Run the OpenChalk engine for fully local listening.</p>}
        </div>

        {turns.length > 0 && (
          <div className="card stack small">
            <strong>You said</strong>
            {turns.slice(-5).map((t, i) => <div key={i} className="muted">“{t}”</div>)}
            <button disabled={summarizing} onClick={wrapUp}>{summarizing && <span className="spinner" />} Wrap up session</button>
          </div>
        )}
        {summary && <SummaryCard s={summary} onClose={() => setSummary(null)} />}
      </aside>
    </div>
  );
}
