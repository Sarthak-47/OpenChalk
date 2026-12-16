"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Cite } from "@/components/Cite";
import { useGenerate } from "@/components/Generate";
import { Md } from "@/components/Md";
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
    lineRefs.current[index]?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [index]);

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
    <div className="stack" style={{ maxWidth: 860 }}>
      <div className="card stack">
        <div className="row">
          <label htmlFor="len" style={{ margin: 0 }}>Length</label>
          <select id="len" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} style={{ width: "auto" }}>
            {PODCAST_LENGTHS.map((m) => <option key={m} value={m}>{m} min</option>)}
          </select>
          <input value={focus} onChange={(e) => setFocus(e.target.value)} placeholder="Focus (optional), e.g. Thevenin and Norton" style={{ flex: 1 }} />
          <button
            className="primary"
            disabled={gen.busy || !hasSources}
            onClick={async () => {
              stop();
              const p = await gen.run({ kind: "podcast", minutes, focus: focus.trim() || undefined });
              if (p) {
                setPodcast(p);
                setIndex(0);
              }
            }}
          >
            {podcast ? "New episode" : "Make an episode"}
          </button>
        </div>
        <p className="small muted">
          {HOSTS.A} explains, {HOSTS.B} asks what you might ask (and sometimes gets it wrong on purpose). Pause any time to ask your own question.
        </p>
        {!hasSources && <div className="empty">Add material on the Sources tab first.</div>}
      </div>
      {gen.status}

      {podcast && (
        <>
          <div className="card stack" style={{ position: "sticky", top: 8, zIndex: 2 }}>
            <div className="row between">
              <strong>{podcast.title}</strong>
              <span className="small muted">
                {podcast.lines.length} lines · about {podcast.minutes} min
              </span>
            </div>
            <div className="row">
              {playing ? (
                <button className="primary" onClick={stop}>Pause</button>
              ) : (
                <button className="primary" onClick={() => playFrom(index >= podcast.lines.length - 1 ? 0 : index)}>{index > 0 ? "Resume" : "Play"}</button>
              )}
              <button onClick={() => playFrom(Math.max(0, index - 1))} aria-label="Previous line">⏮</button>
              <button onClick={() => playFrom(Math.min(podcast.lines.length - 1, index + 1))} aria-label="Next line">⏭</button>
              <button onClick={startAsking}>✋ Ask a question</button>
              <span className="spacer" />
              {!engineTts && (
                <select value={rate} onChange={(e) => setRate(Number(e.target.value))} aria-label="Speed" style={{ width: "auto" }} title="Speed (applies from the next line)">
                  {[0.8, 1, 1.2, 1.4, 1.6].map((r) => <option key={r} value={r}>{r}×</option>)}
                </select>
              )}
              <a className="btn" href={`/api/sets/${setId}/export?what=podcast`}>Script</a>
            </div>
            {asking && (
              <div className="stack">
                <form className="row" onSubmit={(e) => { e.preventDefault(); ask(question); }}>
                  {canListen && <button type="button" className="mic" onClick={listen} aria-label="Ask by voice">🎙</button>}
                  <input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Ask about what you just heard…" style={{ flex: 1 }} autoFocus />
                  <button className="primary" disabled={answering || !question.trim()}>{answering && <span className="spinner" />} Ask</button>
                  <button type="button" onClick={() => { setAsking(false); playFrom(index); }}>Back to episode</button>
                </form>
                {answer && <div className="notice"><strong>{HOSTS.A}:</strong> <Md text={answer} /></div>}
              </div>
            )}
          </div>

          <div className="stack">
            {podcast.lines.map((l, i) => {
              const now = i === index;
              const words = splitWords(l.text);
              return (
                <div
                  key={i}
                  ref={(el) => { lineRefs.current[i] = el; }}
                  className={`podcast-line ${l.host === "A" ? "host-a" : "host-b"} ${now ? "now" : ""}`}
                  onClick={() => playFrom(i)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => e.key === "Enter" && playFrom(i)}
                >
                  <div className="row between small">
                    <strong>{HOSTS[l.host]}</strong>
                    <Cite c={l.citation} />
                  </div>
                  <p style={{ margin: "4px 0" }}>
                    {now && playing ? words.map((w, k) => <span key={k} className={k <= word ? "" : "spoken"}>{w} </span>) : l.text}
                  </p>
                  {l.formula && <Md text={`$$${l.formula}$$`} />}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
