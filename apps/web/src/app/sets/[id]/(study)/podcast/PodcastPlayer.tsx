"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Cite } from "@/components/Cite";
import { useGenerate } from "@/components/Generate";
import { Icon } from "@/components/Icon";
import { Md } from "@/components/Md";
import { NeedSources, PageHead } from "@/components/PageHead";
import { browserSttAvailable, listenOnce } from "@/lib/live/mic";
import { BrowserSpeaker, EngineSpeaker, listVoices, splitWords, type Speaker } from "@/lib/live/speaker";
import { HOSTS, PODCAST_LENGTHS, type Host, type Podcast } from "@/lib/podcast-shared";

const noSubscribe = () => () => {};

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
  const [index, setIndex] = useState(0);
  const [word, setWord] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const [asking, setAsking] = useState(false);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [answering, setAnswering] = useState(false);
  const gen = useGenerate<Podcast>(setId);
  const canListen = useSyncExternalStore(noSubscribe, browserSttAvailable, () => false);

  const abort = useRef<AbortController | null>(null);
  const speakers = useRef<Record<Host, Speaker> | null>(null);
  const lineRefs = useRef<(HTMLDivElement | null)[]>([]);

  const makeSpeakers = (): Record<Host, Speaker> => {
    if (engineTts) return { A: new EngineSpeaker("af_heart"), B: new EngineSpeaker("am_michael") };
    const [a, b] = pickVoices();
    return { A: new BrowserSpeaker(a, rate), B: new BrowserSpeaker(b, rate) };
  };

  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    if (playing) lineRefs.current[index]?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [index, playing]);

  function stop() {
    abort.current?.abort();
    abort.current = null;
    setPlaying(false);
    setWord(-1);
  }

  async function playFrom(start: number) {
    if (!podcast) return;
    stop();
    const ctl = new AbortController();
    abort.current = ctl;
    speakers.current = makeSpeakers();
    setPlaying(true);
    for (let i = start; i < podcast.lines.length && !ctl.signal.aborted; i++) {
      setIndex(i);
      setWord(-1);
      const line = podcast.lines[i];
      await speakers.current[line.host].speak(line.text, setWord, ctl.signal);
    }
    if (!ctl.signal.aborted) {
      setPlaying(false);
      setWord(-1);
    }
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
      await (speakers.current ?? makeSpeakers()).A.speak(forSpeech(text), () => {}, ctl.signal);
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
              if (p) {
                setPodcast(p);
                setIndex(0);
              }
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
                <span className="small muted">about {podcast.minutes} min</span>
              </div>
              <div className="row">
                {playing ? (
                  <button className="primary" onClick={stop}><Icon name="pause" /> Pause</button>
                ) : (
                  <button className="primary" onClick={() => playFrom(index >= podcast.lines.length - 1 ? 0 : index)}><Icon name="play" /> {index > 0 ? "Resume" : "Play"}</button>
                )}
                <button className="ghost icon-only" onClick={() => playFrom(Math.max(0, index - 1))} aria-label="Previous line"><Icon name="prev" /></button>
                <button className="ghost icon-only" onClick={() => playFrom(Math.min(podcast.lines.length - 1, index + 1))} aria-label="Next line"><Icon name="next" /></button>
                <button onClick={startAsking}><Icon name="hand" /> Ask a question</button>
                <span className="spacer" />
                {!engineTts && (
                  <select value={rate} onChange={(e) => setRate(Number(e.target.value))} aria-label="Speed" title="Applies from the next line">
                    {[0.8, 1, 1.2, 1.4, 1.6].map((r) => <option key={r} value={r}>{r}× speed</option>)}
                  </select>
                )}
                <a className="btn ghost" href={`/api/sets/${setId}/export?what=podcast`}>Script</a>
              </div>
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
