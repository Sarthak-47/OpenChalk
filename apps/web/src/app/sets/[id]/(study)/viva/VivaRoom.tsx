"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Cite } from "@/components/Cite";
import { Icon } from "@/components/Icon";
import { Md } from "@/components/Md";
import { NeedSources, PageHead } from "@/components/PageHead";
import { postJson } from "@/lib/client";
import { BrowserSpeaker, EngineSpeaker, unlockSpeech, type Speaker } from "@/lib/live/speaker";
import { useListening } from "@/lib/live/useListening";
import { speakable } from "@/lib/tutor/speakable";
import { readLocal, useLocal } from "@/lib/useLocal";
import { LENGTHS, markOf, tally, verdictOf, type VivaResult, type VivaView } from "@/lib/viva-shared";

const ALOUD = "openchalk:viva:aloud";
const HEARD = { full: "Said", partly: "Partly", no: "Left out" } as const;

export function VivaRoom({ setId, topics, initialTopic, initial, hasSources, stt, tts }: {
  setId: string;
  topics: string[];
  initialTopic: string;
  initial: VivaView | null;
  hasSources: boolean;
  stt: boolean;
  tts: boolean;
}) {
  const [viva, setViva] = useState(initial);
  const [topic, setTopic] = useState(initialTopic);
  const [count, setCount] = useState<number>(6);
  const [aloud, setAloud] = useLocal(ALOUD, true);
  const [busy, setBusy] = useState<"" | "start" | "answer" | "end">("");
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [simpler, setSimpler] = useState(false);
  const mic = useListening({ local: stt, keep: true, onText: (t) => setText((v) => (v ? `${v.trimEnd()} ${t}` : t)) });

  /* ---------- the examiner's voice ---------- */
  const voice = useRef<{ by: Speaker; ctl: AbortController } | null>(null);
  const hush = () => {
    voice.current?.ctl.abort();
    voice.current?.by.stop();
    voice.current = null;
  };
  useEffect(() => hush, []);

  /** Asks, then listens, as an examiner would. The browser's own recogniser sends sound away, so that one waits for a click. */
  async function say(line: string, thenListen = true) {
    hush();
    await mic.stop();
    const ctl = new AbortController();
    const by = tts ? new EngineSpeaker("am_michael") : new BrowserSpeaker();
    voice.current = { by, ctl };
    await by.speak(speakable(line), () => {}, ctl.signal);
    if (!ctl.signal.aborted && thenListen && stt) void mic.start();
  }

  const open = viva && !viva.results ? viva.talk[viva.talk.length - 1] : undefined;
  const area = useRef<HTMLTextAreaElement>(null);
  const top = useRef<HTMLDivElement>(null);

  function show(v: VivaView) {
    setViva(v);
    setSimpler(false);
    setText("");
    const next = v.results ? undefined : v.talk[v.talk.length - 1];
    if (next && readLocal(ALOUD, true)) void say(next.ask);
    setTimeout(() => {
      if (!next) top.current?.scrollIntoView({ block: "start" });
      else if (matchMedia("(pointer: fine)").matches) area.current?.focus({ preventScroll: true });
    }, 0);
  }

  async function send(what: typeof busy, body: () => object | Promise<object>) {
    if (busy) return;
    unlockSpeech();
    hush();
    setBusy(what);
    setError("");
    try {
      const sent = await body();
      show(await postJson<VivaView>(`/api/sets/${setId}/viva`, sent));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  const begin = (t: string) => send("start", () => ({ action: "start", topic: t.trim(), count }));

  // The last words may still be on their way from the microphone when Done is pressed.
  const latest = useRef(text);
  useEffect(() => {
    latest.current = text;
  });
  const answer = (pass = false) =>
    send("answer", async () => {
      await mic.stop();
      await new Promise((r) => setTimeout(r, 0));
      return { action: "answer", turn: viva!.turn, text: pass ? "" : latest.current };
    });

  const past = viva && !viva.results ? viva.talk.slice(0, -1) : [];
  return (
    <>
      <PageHead title="Viva practice" sub="An examiner asks, listens and follows up. You hear how it went at the end, as in the real one.">
        {viva?.results && <button onClick={() => { setViva(null); setTopic(""); }}>New viva</button>}
        {open && <button disabled={busy !== ""} onClick={() => void send("end", async () => { await mic.stop(); return { action: "end" }; })}>End it here</button>}
      </PageHead>
      <div className="read stack viva" ref={top}>
        {!hasSources && !viva && <NeedSources setId={setId} what="The questions come" />}
        {hasSources && !viva && (
          <form className="card stack" onSubmit={(e) => { e.preventDefault(); void begin(topic); }}>
            <div>
              <label htmlFor="viva-topic">What is the viva on?</label>
              <input id="viva-topic" value={topic} onChange={(e) => setTopic(e.target.value)} maxLength={200} placeholder="Everything in this subject, or an experiment or topic" />
            </div>
            {topics.length > 0 && <div className="row">{topics.map((t) => <button key={t} type="button" className="chip" aria-pressed={topic === t} onClick={() => setTopic(topic === t ? "" : t)}>{t}</button>)}</div>}
            <div className="row">
              <div className="segmented" role="group" aria-label="How many questions">
                {LENGTHS.map((n) => <button key={n} type="button" aria-pressed={count === n} onClick={() => setCount(n)}>{n}</button>)}
              </div>
              <span>questions</span>
              <label className="check"><input type="checkbox" checked={aloud} onChange={(e) => setAloud(e.target.checked)} /> Ask me out loud</label>
            </div>
            <button className="primary" disabled={busy !== ""}>{busy === "start" && <span className="spinner" />} {busy === "start" ? "The examiner is reading your material…" : "Start the viva"}</button>
          </form>
        )}
        {error && <p className="notice bad small" role="alert">{error}</p>}

        {viva && open && (
          <>
            <section className="slate asks" aria-live="polite">
              <p className="count">Question {viva.at + 1} of {viva.total}{viva.probing && ", follow-up"}</p>
              <h2>{simpler && viva.easier ? viva.easier : open.ask}</h2>
              <div className="row">
                <button type="button" disabled={busy !== ""} onClick={() => { unlockSpeech(); void say(simpler && viva.easier ? viva.easier : open.ask); }}><Icon name="voice" /> Say it{aloud ? " again" : ""}</button>
                {viva.easier && !simpler && <button type="button" disabled={busy !== ""} onClick={() => { setSimpler(true); if (aloud) void say(viva.easier!); }}>Put it another way</button>}
              </div>
            </section>
            <form className="composer" onSubmit={(e) => { e.preventDefault(); void answer(); }}>
              <textarea
                ref={area}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (text.trim()) void answer(); } }}
                placeholder={mic.on ? "Listening. Take your time, pauses are fine." : mic.can ? "Press Speak and answer out loud, or type" : "Type what you would say"}
                aria-label="Your answer"
                title="Enter sends, Shift+Enter starts a new line"
                rows={4}
                maxLength={6000}
                disabled={busy !== ""}
              />
              <div className="bar">
                {mic.can && <button type="button" className={`mic ${mic.on ? "on" : ""}`} disabled={busy !== ""} onClick={() => { hush(); void (mic.on ? mic.stop() : mic.start()); }}><Icon name="mic" /> {mic.on ? "Stop" : "Speak"}</button>}
                <span className="grow" />
                <button type="button" className="ghost" disabled={busy !== ""} onClick={() => void answer(true)}>I don&apos;t know</button>
                <button className="primary send" disabled={busy !== "" || (!text.trim() && !mic.on)}>{busy === "answer" && <span className="spinner" />} {busy === "answer" ? "Listening back" : "Done"}</button>
              </div>
            </form>
            {mic.error && <p className="small bad-text" role="alert">{mic.error}</p>}
            {past.length > 0 && (
              <details className="what-you-said">
                <summary>What was said so far</summary>
                <Talk talk={past} />
              </details>
            )}
          </>
        )}

        {viva?.results && <Outcome setId={setId} viva={viva} results={viva.results} busy={busy !== ""} onAgain={() => void send("start", () => ({ action: "again" }))} />}
      </div>
    </>
  );
}

function Talk({ talk }: { talk: VivaView["talk"] }) {
  return (
    <dl className="talk">
      {talk.map((e, i) => (
        <div key={i}>
          <dt>{e.ask}</dt>
          <dd>{e.answer || <span className="muted">No answer</span>}</dd>
        </div>
      ))}
    </dl>
  );
}

function Outcome({ setId, viva, results, busy, onAgain }: { setId: string; viva: VivaView; results: VivaResult[]; busy: boolean; onAgain: () => void }) {
  const { got, of } = tally(results);
  const weak = results.filter((r) => markOf(r) < 0.75);
  return (
    <>
      <section className="card stack">
        <p className="viva-score"><b>{Number.isInteger(got) ? got : Math.floor(got) ? `${Math.floor(got)}½` : "½"}</b> of the {of} things an examiner listens for{viva.topic ? <>, on {viva.topic}</> : ""}.</p>
        <p>{weak.length === 0 ? "Every question was well answered." : `${results.length - weak.length} of ${results.length} question${results.length === 1 ? "" : "s"} well answered.${viva.cardsAdded ? ` ${viva.cardsAdded === 1 ? "The other is" : `The other ${viva.cardsAdded} are`} in your flashcards now.` : ""}`}</p>
        <div className="row">
          {weak.length > 0 && <button className="primary" disabled={busy} onClick={onAgain}>Ask me {weak.length === 1 ? "that one" : `those ${weak.length}`} again</button>}
          {weak.length > 0 && <Link className="btn" href={`/sets/${setId}/cards`}>Flashcards</Link>}
        </div>
      </section>
      {results.map((r, i) => {
        const [word, tone] = verdictOf(markOf(r));
        return (
          <section key={i} className="card stack tight">
            <div className="row top between">
              <h2 className="grow">{r.question}</h2>
              <span className={`badge ${tone}`}>{word}</span>
            </div>
            <ul className="heard">
              {r.points.map((p, j) => <li key={j} data-said={p.said}><Icon name={p.said === "no" ? "cross" : "check"} /><span><Md text={p.point} inline /></span><small>{HEARD[p.said]}</small></li>)}
            </ul>
            {r.wrong && <div className="notice bad small"><Md text={r.wrong} /></div>}
            <p className="small muted">A good answer</p>
            <Md text={r.model} />
            <Cite c={r.citation} />
            <details className="what-you-said">
              <summary>What you said</summary>
              <Talk talk={r.exchanges} />
            </details>
          </section>
        );
      })}
    </>
  );
}
