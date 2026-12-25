"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Cite } from "@/components/Cite";
import { useGenerate } from "@/components/Generate";
import { Icon } from "@/components/Icon";
import { Md } from "@/components/Md";
import { NeedSources, PageHead } from "@/components/PageHead";
import { browserSttAvailable, listenOnce } from "@/lib/live/mic";
import { speakable } from "@/lib/tutor/speakable";
import { BrowserSpeaker, EngineSpeaker, listVoices, splitWords, type Speaker, unlockSpeech } from "@/lib/live/speaker";
import { HOSTS, listeningFor, minutesLeft, PODCAST_LENGTHS, type Host, type Listening, type Podcast, type Recall, type RecallResult } from "@/lib/podcast-shared";
import { readLocal, useLocal, writeLocal } from "@/lib/useLocal";

const noSubscribe = () => () => {};

/** What a recall pause does: wait for the listener, carry on by itself, or not happen. */
type RecallMode = "wait" | "handsfree" | "off";
const MODE_KEY = "openchalk:podcast-recall";
const RATE_KEY = "openchalk:podcast-speed";
const THINK_SECONDS = 10;

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => { clearTimeout(t); resolve(); }, { once: true });
  });
}

/** Speech-friendly text: no markdown or LaTeX markup. */
export function forSpeech(md: string): string {
  return md
    .replace(/\$\$?([^$]+)\$\$?/g, (_, m: string) => m.replace(/\\(frac|cdot|times)/g, " ").replace(/[\\{}^_]/g, " "))
    .replace(/[*#`>|]/g, "")
    .replace(/\(\s*[^()]*\b(p\.|¶|§|at \d)[^()]*\)/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Two clearly different voices from what the browser offers. */
function pickVoices(): [string | null, string | null] {
  const vs = listVoices();
  if (vs.length === 0) return [null, null];
  const female = vs.find((v) => /female|zira|samantha|aria|jenny|libby|sonia|susan|hazel|heera/i.test(v.name));
  const male = vs.find((v) => /male|david|mark|guy|ryan|daniel|george|ravi|alex/i.test(v.name) && !/female/i.test(v.name));
  const a = female ?? vs[0];
  const b = male && male.name !== a.name ? male : vs.find((v) => v.name !== a.name) ?? a;
  return [a.name, b.name];
}

export function PodcastPlayer({ setId, initial, hasSources, engineTts }: { setId: string; initial: Podcast | null; hasSources: boolean; engineTts: boolean }) {
  const [podcast, setPodcast] = useState<Podcast | null>(initial);
  const [minutes, setMinutes] = useState<number>(5);
  const [focus, setFocus] = useState("");
  const [word, setWord] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useLocal<number>(RATE_KEY, 1);
  const [mode, setMode] = useLocal<RecallMode>(MODE_KEY, "wait");
  const [recall, setRecall] = useState<{ q: Recall; shown: boolean; handsfree: boolean } | null>(null);
  const [asking, setAsking] = useState(false);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [answering, setAnswering] = useState(false);
  const gen = useGenerate<Podcast>(setId, "podcast");
  const canListen = useSyncExternalStore(noSubscribe, browserSttAvailable, () => false);

  const abort = useRef<AbortController | null>(null);
  const lineRefs = useRef<(HTMLDivElement | null)[]>([]);

  const recallRef = useRef<HTMLElement | null>(null);

  const placeKey = `openchalk:podcast:${setId}`;
  const [saved] = useLocal<Listening | null>(placeKey, null);
  const place = podcast ? listeningFor(podcast, saved) : null;
  const index = place?.index ?? 0;
  const recalls = podcast?.recalls ?? [];

  /** Read fresh each time: playback runs for minutes, long after the render that started it. */
  const current = (p: Podcast) => listeningFor(p, readLocal<Listening | null>(placeKey, null));
  const keep = (p: Podcast, patch: Partial<Listening>) => writeLocal(placeKey, { ...current(p), ...patch });

  const ready = useRef<{ host: Host; speed: number; by: Speaker } | null>(null);
  function speaker(host: Host): Speaker {
    const speed = readLocal<number>(RATE_KEY, 1);
    const kept = ready.current;
    if (kept?.host === host && kept.speed === speed) {
      ready.current = null;
      return kept.by;
    }
    if (engineTts) return new EngineSpeaker(host === "A" ? "af_heart" : "am_michael", speed);
    const [a, b] = pickVoices();
    return new BrowserSpeaker(host === "A" ? a : b, speed);
  }

  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    if (playing) lineRefs.current[index]?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [index, playing]);
  useEffect(() => {
    if (recall && !recall.handsfree) recallRef.current?.focus({ preventScroll: true });
  }, [recall]);

  function stop() {
    abort.current?.abort();
    abort.current = null;
    ready.current?.by.stop();
    ready.current = null;
    setPlaying(false);
    setWord(-1);
    setRecall(null);
  }

  async function playFrom(start: number) {
    unlockSpeech();
    if (!podcast) return;
    stop();
    setAsking(false);
    const ctl = new AbortController();
    abort.current = ctl;
    setPlaying(true);
    keep(podcast, { finished: false });
    for (let i = start; i < podcast.lines.length; i++) {
      keep(podcast, { index: i });
      setWord(-1);
      const line = podcast.lines[i];
      const voice = speaker(line.host);
      // The next line is made while this one plays, so that there is no gap between them.
      const following = engineTts && !podcast.recalls?.some((r) => r.after === i) ? podcast.lines[i + 1] : undefined;
      const spoken = voice.speak(speakable(line.text), setWord, ctl.signal);
      if (following) {
        const by = speaker(following.host);
        by.prepare?.(speakable(following.text));
        ready.current = { host: following.host, speed: readLocal<number>(RATE_KEY, 1), by };
      }
      await spoken;
      if (ctl.signal.aborted) return;

      const m = readLocal<RecallMode>(MODE_KEY, "wait");
      const q = podcast.recalls?.find((r) => r.after === i);
      if (!q || m === "off" || current(podcast).results[i]) continue;
      const handsfree = m === "handsfree";
      setRecall({ q, shown: false, handsfree });
      if (!handsfree) setPlaying(false);
      await speaker("A").speak(speakable(`Quick check. ${q.question}`), () => {}, ctl.signal);
      if (!handsfree || ctl.signal.aborted) return;
      await sleep(THINK_SECONDS * 1000, ctl.signal);
      if (ctl.signal.aborted) return;
      setRecall({ q, shown: true, handsfree });
      await speaker("A").speak(speakable(q.answer), () => {}, ctl.signal);
      if (ctl.signal.aborted) return;
      keep(podcast, { results: { ...current(podcast).results, [i]: "heard" } });
      setRecall(null);
    }
    finish();
  }

  function finish() {
    if (!podcast) return;
    stop();
    keep(podcast, { index: podcast.lines.length - 1, finished: true });
  }

  function restart() {
    if (!podcast) return;
    keep(podcast, { index: 0, finished: false, results: {} });
    void playFrom(0);
  }

  function reveal() {
    if (!recall) return;
    abort.current?.abort();
    setRecall({ ...recall, shown: true });
  }

  function answerRecall(result: RecallResult) {
    if (!podcast || !recall) return;
    const { q } = recall;
    keep(podcast, { results: { ...current(podcast).results, [q.after]: result } });
    if (result === "missed") {
      void fetch(`/api/sets/${setId}/attempts`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          activity: "podcast",
          question: q.question,
          correct: false,
          mistake: { front: q.question, back: q.formula ? `${q.answer}\n\n$$${q.formula}$$` : q.answer, tag: q.topic },
        }),
      });
    }
    if (q.after + 1 < podcast.lines.length) void playFrom(q.after + 1);
    else finish();
  }

  async function ask(q: string) {
    if (!podcast || !q.trim()) return;
    setAnswering(true);
    setAnswer("");
    const line = podcast.lines[index];
    try {
      const res = await fetch(`/api/sets/${setId}/tutor`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ thread: "podcast", message: `(I am listening to a study podcast. It had just said: "${line?.text ?? ""}")\n${q.trim()}` }),
      });
      if (!res.ok || !res.body) throw new Error("The tutor could not answer.");
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let text = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        text += value;
        setAnswer(text);
      }
      const ctl = new AbortController();
      abort.current = ctl;
      await speaker("A").speak(forSpeech(speakable(text)), () => {}, ctl.signal);
    } catch (e) {
      setAnswer((e as Error).message);
    } finally {
      setAnswering(false);
    }
  }

  function startAsking() {
    stop();
    setAsking(true);
    setAnswer("");
    setQuestion("");
  }

  function listen() {
    const h = listenOnce(setQuestion);
    h.done.then((t) => {
      if (t) void ask(t);
    });
  }

  return (
    <>
      <PageHead title="Podcast" sub={`${HOSTS.A} explains, ${HOSTS.B} asks what you might ask, and sometimes gets it wrong on purpose. Stop them any time with your own question.`} />
      <div className="stack read">
        {!hasSources ? <NeedSources setId={setId} what="Episodes are written" /> : (
          <form
            className="row"
            onSubmit={async (e) => {
              e.preventDefault();
              stop();
              const p = await gen.run({ kind: "podcast", minutes, focus: focus.trim() || undefined });
              if (p) setPodcast(p);
            }}
          >
            <select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} aria-label="Length">
              {PODCAST_LENGTHS.map((m) => <option key={m} value={m}>{m} minutes</option>)}
            </select>
            <input className="grow" value={focus} onChange={(e) => setFocus(e.target.value)} placeholder="Focus (optional), e.g. Thevenin and Norton" aria-label="Focus" />
            <button className={podcast ? "" : "primary"} disabled={gen.busy}>{podcast ? "New episode" : "Make an episode"}</button>
          </form>
        )}
        {gen.status}

        {podcast && (
          <>
            <section className="player stack">
              <div className="row between">
                <h2 style={{ margin: 0 }}>{podcast.title}</h2>
                <span className="small muted">{index > 0 && !place?.finished ? `about ${minutesLeft(podcast, index)} min left` : `about ${podcast.minutes} min`}</span>
              </div>
              <div className="row">
                {recall && !recall.handsfree ? (
                  <button onClick={() => answerRecall("heard")}><Icon name="next" /> Skip the question</button>
                ) : playing ? (
                  <button className="primary" onClick={stop}><Icon name="pause" /> Pause</button>
                ) : (
                  <button className="primary" onClick={() => (place?.finished ? restart() : playFrom(index))}><Icon name="play" /> {place?.finished ? "Play again" : index > 0 ? "Resume" : "Play"}</button>
                )}
                <button className="ghost icon-only" onClick={() => playFrom(Math.max(0, index - 1))} aria-label="Previous line"><Icon name="prev" /></button>
                <button className="ghost icon-only" onClick={() => playFrom(Math.min(podcast.lines.length - 1, index + 1))} aria-label="Next line"><Icon name="next" /></button>
                <button onClick={startAsking}><Icon name="hand" /> Ask a question</button>
              </div>
              {recall && (
                <section className="recall stack" ref={recallRef} tabIndex={-1} aria-label="Recall pause" aria-live="polite">
                  <p className="question-text"><Md text={recall.q.question} inline /></p>
                  {recall.shown ? (
                    <>
                      <div>
                        <p><Md text={recall.q.answer} inline /></p>
                        {recall.q.formula && <Md text={`$$${recall.q.formula}$$`} />}
                        {recall.q.citation && <Cite c={recall.q.citation} />}
                      </div>
                      {!recall.handsfree && (
                        <div className="row">
                          <button className="primary" onClick={() => answerRecall("got")}><Icon name="check" /> I had it</button>
                          <button onClick={() => answerRecall("missed")}>Missed it, make a flashcard</button>
                        </div>
                      )}
                    </>
                  ) : recall.handsfree ? (
                    <p className="small muted">Think it through. The answer comes in {THINK_SECONDS} seconds.</p>
                  ) : (
                    <div className="row">
                      <button className="primary" onClick={reveal}>Show the answer</button>
                      <span className="small muted">Say it aloud first.</span>
                    </div>
                  )}
                </section>
              )}
              {place?.finished && !recall && <Finished setId={setId} recalls={recalls} results={place.results} />}
              {podcast.recalls === undefined && (
                <div className="row">
                  <span className="small muted">This episode has no recall pauses yet: short questions about what you just heard.</span>
                  <button
                    disabled={gen.busy}
                    onClick={async () => {
                      stop();
                      const p = await gen.run({ kind: "recalls" });
                      if (p) setPodcast(p);
                    }}
                  >
                    Add recall pauses
                  </button>
                </div>
              )}
              {asking && (
                <div className="stack">
                  <form className="row" onSubmit={(e) => { e.preventDefault(); ask(question); }}>
                    {canListen && <button type="button" className="icon-only" onClick={listen} aria-label="Ask by voice"><Icon name="mic" /></button>}
                    <input className="grow" value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Ask about what you just heard" aria-label="Your question" autoFocus />
                    <button className="primary" disabled={answering || !question.trim()}>{answering && <span className="spinner" />} Ask</button>
                    <button type="button" className="ghost" onClick={() => { setAsking(false); playFrom(index); }}>Back to the episode</button>
                  </form>
                  {answer && <div className="notice"><strong>{HOSTS.A}:</strong> <Md text={answer} /></div>}
                </div>
              )}
            </section>

            <div className="row">
              {recalls.length > 0 && (
                <select value={mode} onChange={(e) => setMode(e.target.value as RecallMode)} aria-label="Recall pauses">
                  <option value="wait">Pauses wait for me</option>
                  <option value="handsfree">Pauses hands-free</option>
                  <option value="off">No recall pauses</option>
                </select>
              )}
              <select value={rate} onChange={(e) => setRate(Number(e.target.value))} aria-label="Speed" title="Applies from the next line">
                {[0.8, 1, 1.2, 1.4, 1.6].map((r) => <option key={r} value={r}>{r}× speed</option>)}
              </select>
              <a className="btn ghost" href={`/api/sets/${setId}/export?what=podcast`}>Script</a>
            </div>

            <div>
              {podcast.lines.map((l, i) => {
                const now = i === index;
                const words = splitWords(l.text);
                return (
                  <div
                    key={i}
                    ref={(el) => { lineRefs.current[i] = el; }}
                    className={`line ${l.host === "B" ? "b" : ""} ${now ? "now" : ""}`}
                    onClick={() => playFrom(i)}
                    role="button"
                    aria-label={`Play from ${HOSTS[l.host]}: ${l.text}`}
                    tabIndex={0}
                    onKeyDown={(e) => e.key === "Enter" && playFrom(i)}
                  >
                    <span className="who">{HOSTS[l.host]}</span>
                    <div>
                      <p>{now && playing ? words.map((w, k) => <span key={k} className={k <= word ? "" : "later"}>{w} </span>) : l.text}</p>
                      {l.formula && <Md text={`$$${l.formula}$$`} />}
                      {l.citation && <Cite c={l.citation} />}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </>
  );
}

/** The end of an episode: how the recall questions went, and what to do next. */
function Finished({ setId, recalls, results }: { setId: string; recalls: Recall[]; results: Listening["results"] }) {
  const got = recalls.filter((r) => results[r.after] === "got").length;
  const missed = recalls.filter((r) => results[r.after] === "missed");
  const answered = got + missed.length;
  return (
    <div className="stack">
      <p>
        {answered > 0 ? `That is the episode. You remembered ${got} of ${answered}.` : "That is the episode."}
        {missed.length > 0 && " What you missed is in your flashcards now:"}
      </p>
      {missed.length > 0 && <ul>{missed.map((r) => <li key={r.after}><Md text={r.question} inline /></li>)}</ul>}
      <div className="row">
        <Link className="btn" href={`/sets/${setId}/quiz`}>Take a quiz</Link>
        {missed.length > 0 && <Link className="btn ghost" href={`/sets/${setId}/cards`}>See my flashcards</Link>}
      </div>
    </div>
  );
}
