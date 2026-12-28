"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Composer } from "@/components/Composer";
import { Icon } from "@/components/Icon";
import { Md } from "@/components/Md";
import { StoredImage } from "@/components/StoredImage";
import { TopBar } from "@/components/TopBar";
import { postJson } from "@/lib/client";
import { openPdf, type Pdf } from "@/lib/pdf-pages";
import { findWords, penPath, placeNote, type TextBox } from "@/lib/slide-marks";
import type { Point, SlideState } from "@/lib/slides";
import { chatApi } from "@/lib/useChats";
import { useChat, type ChatProps } from "./ChatView";

interface SlideSource {
  id: string;
  name: string;
  kind: string;
  texts: Record<number, string>;
  /** The kind of file that was kept, if it was. */
  file: string | null;
}

/** The student's own slides, with the tutor's pen on them. */
export function SlideView({ source, page: first, slides, ...props }: ChatProps & { page: number; source: SlideSource | null; slides: SlideState }) {
  const { setId, subject, thread, title, engine } = props;
  const chat = useChat({ ...props, write: true });
  const [page, setPage] = useState(first);
  const [points, setPoints] = useState(slides.points);
  /** Which page each question belongs to, those of this visit included. */
  const [asked, setAsked] = useState(slides.asked);
  const [at, setAt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pdf, setPdf] = useState<Pdf | null>(null);
  const [broken, setBroken] = useState(false);
  const [sheet, setSheet] = useState<{ page: number; ratio: number; words: TextBox[] } | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const asPdf = source?.file === "application/pdf" && !broken;
  const asPicture = Boolean(source?.file?.startsWith("image/"));
  const count = asPicture ? 1 : (pdf?.pages ?? Math.max(1, ...Object.keys(source?.texts ?? {}).map(Number)));
  const unit = source?.kind === "pptx" ? "Slide" : "Page";
  const now = points[page];
  const point = now?.[Math.min(at, now.length - 1)];

  useEffect(() => {
    if (!asPdf || !source) return;
    let open: Pdf | null = null;
    let gone = false;
    void fetch(`/api/images/file-${source.id}`)
      .then(async (r) => openPdf(new Uint8Array(await r.arrayBuffer())))
      .then((p) => {
        if (gone) return p.close();
        open = p;
        setPdf(p);
      })
      .catch(() => !gone && setBroken(true));
    return () => {
      gone = true;
      open?.close();
    };
  }, [asPdf, source]);

  useEffect(() => {
    if (!pdf || !canvas.current) return;
    const ctl = new AbortController();
    const width = Math.min(2200, Math.max(900, canvas.current.clientWidth * devicePixelRatio));
    pdf.draw(Math.min(page, pdf.pages), canvas.current, width, ctl.signal).then(
      (s) => setSheet({ page, ...s }),
      () => !ctl.signal.aborted && setBroken(true),
    );
    return () => ctl.abort();
  }, [pdf, page]);

  function go(to: number) {
    const next = Math.min(count, Math.max(1, to));
    if (next === page || !Number.isFinite(next)) return;
    setPage(next);
    setAt(0);
    setError("");
    scroller.current?.scrollTo(0, 0);
    void postJson(chatApi({ setId, thread }), { page: next }, "PATCH").catch(() => {});
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, select") || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === "ArrowRight" || e.key === "PageDown") go(page + 1);
      else if (e.key === "ArrowLeft" || e.key === "PageUp") go(page - 1);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  async function teach() {
    const on = page;
    setBusy(true);
    setError("");
    try {
      const image = !source?.texts[on] && canvas.current?.width && sheet?.page === on ? canvas.current.toDataURL("image/jpeg", 0.8) : undefined;
      const r = await postJson<{ points: Point[] }>(`/api/sets/${setId}/slide`, { thread, page: on, image });
      setPoints((p) => ({ ...p, [on]: r.points }));
      setAt(0);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function question(text: string) {
    setAsked((a) => [...a.slice(0, chat.turns.length), page]);
    void chat.ask(text, { page, about: `${unit} ${page} of "${source?.name}":\n${(source?.texts[page] ?? "(no words could be read on it)").slice(0, 6000)}${now ? `\n\nAlready explained: ${now.map((p) => p.text).join(" ").slice(0, 3000)}` : ""}` });
    setTimeout(() => scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" }), 50);
  }

  if (!source)
    return (
      <>
        <TopBar set={{ id: setId, title: subject }} title={title} />
        <main className="page stack" id="main"><p>The file these slides came from was removed.</p><Link className="btn" href="/slides">Choose other slides</Link></main>
      </>
    );

  const turns = chat.turns.filter((_, i) => (asked[i] ?? first) === page);
  const ready = sheet?.page === page;
  const marked = (now ?? []).map((p) => (ready && p.quote ? findWords(p.quote, sheet.words) : []));
  const height = 1000 / (sheet?.ratio ?? 4 / 3);
  return (
    <>
      <TopBar set={{ id: setId, title: subject }} title={title}>
        <Link className="btn" href={`/sets/${setId}/cards`}><Icon name="cards" /><span className="btn-label">Flashcards</span><span className="sr-only"> of {subject}</span></Link>
      </TopBar>
      <main className="deck" id="main">
        <section className="deck-stage" aria-label={`${unit} ${page} of ${count}`}>
          {asPicture ? (
            <div className="sheet photo"><StoredImage id={`file-${source.id}`} alt={source.name} /></div>
          ) : asPdf ? (
            <div className="sheet" style={{ "--shape": String(sheet?.ratio ?? 4 / 3), "--ratio": sheet?.ratio ?? 4 / 3 } as CSSProperties}>
              <canvas ref={canvas} role="img" aria-label={source.texts[page]?.slice(0, 300) ?? `${unit} ${page}`} />
              {!sheet && <p className="opening muted"><span className="spinner" /> Opening {source.name}…</p>}
              {ready && (
                <svg className="tutor-pen" viewBox={`0 0 1000 ${height}`} aria-hidden="true" key={`${page}-${now?.length ?? 0}`}>
                  {marked.map((rects, i) => {
                    const p = now![i];
                    const last = rects.at(-1);
                    const spot = last && p.note ? placeNote(last, p.note, sheet.words, height) : null;
                    return (
                      <g key={i} className={i === at ? "on" : ""}>
                        {rects.map((r, k) => <path key={k} pathLength={1} d={penPath(r, rects.length > 1 ? "underline" : (p.mark ?? "circle"))} />)}
                        {spot && <text x={spot.x} y={spot.y}>{p.note}</text>}
                      </g>
                    );
                  })}
                </svg>
              )}
            </div>
          ) : (
            <div className="sheet words"><Words text={source.texts[page] ?? "There are no words on this one."} quote={point?.quote} /></div>
          )}
          <nav className="turner" aria-label="Slides">
            <button className="ib" aria-label="Previous" disabled={page <= 1} onClick={() => go(page - 1)}><Icon name="left" /></button>
            <label className="row" style={{ gap: 6 }}>{unit} <input key={page} defaultValue={page} inputMode="numeric" aria-label={`${unit} number`} onKeyDown={(e) => e.key === "Enter" && go(Number(e.currentTarget.value))} onBlur={(e) => go(Number(e.currentTarget.value))} /> of {count}</label>
            <button className="ib" aria-label="Next" disabled={page >= count} onClick={() => go(page + 1)}><Icon name="right" /></button>
          </nav>
        </section>
        <aside className="explain" aria-label="Explanation">
          <div className="scroll" ref={scroller}>
            {now ? (
              <>
                <h2>In plain words</h2>
                <div aria-live="polite">
                  {now.map((p, i) => <button key={i} className="point" aria-current={i === at ? "true" : undefined} onClick={() => setAt(i)}><Md text={p.text} inline /></button>)}
                </div>
              </>
            ) : (
              <>
                <h2>{busy ? "Reading it…" : `${unit} ${page}`}</h2>
                <p className="muted">{busy ? "The tutor is working out what matters on this one." : "The tutor can go through it with you, marking what matters as it explains. Or ask about anything on it."}</p>
              </>
            )}
            {broken && <p className="notice warn small" style={{ marginTop: 14 }}>The pages of this file could not be drawn, so only its words are shown.</p>}
            {!source.file && source.kind === "pdf" && <p className="muted small" style={{ marginTop: 14 }}>Only the words of this file are here. Add it again to see its pages as they are.</p>}
            {source.kind === "pptx" && page === 1 && <p className="muted small" style={{ marginTop: 14 }}>PowerPoint files show their words only. Save them as PDF and add that to see the pictures.</p>}
            {turns.map((t) => (
              <div key={t.id}>
                <div className="me"><div>{t.user}</div></div>
                {t.text ? <Md text={t.text} /> : t.live ? <p className="muted"><span className="spinner" /> Thinking…</p> : null}
                {!t.live && !t.text && t === chat.turns.at(-1) && <p className="notice small">{t.error ?? "No answer yet."} <button className="link" onClick={() => void chat.ask(t.user, { again: true, page })}>Answer it</button></p>}
              </div>
            ))}
            {error && <p className="notice bad small" role="alert" style={{ marginTop: 14 }}>{error}</p>}
          </div>
          <div className="replies">
            {now && at < now.length - 1 && <button onClick={() => setAt(at + 1)}>Next point</button>}
            {!now && <button className="primary" disabled={busy} onClick={() => void teach()}>{busy && <span className="spinner" />} Teach me this {unit.toLowerCase()}</button>}
            {now && at >= now.length - 1 && page < count && <button onClick={() => go(page + 1)}>Next {unit.toLowerCase()}</button>}
          </div>
          <Composer hint={`Ask about this ${unit.toLowerCase()}`} onSend={question} busy={chat.busy} onStop={chat.stop} stt={engine.stt} />
        </aside>
      </main>
    </>
  );
}

/** A slide of which only the words are known. */
function Words({ text, quote }: { text: string; quote?: string }) {
  let left = quote?.toLowerCase();
  return text.split(/\n+/).map((line, i) => {
    const k = left ? line.toLowerCase().indexOf(left) : -1;
    if (k < 0) return <p key={i}>{line.includes("$") ? <Md text={line} inline /> : line}</p>;
    const n = left!.length;
    left = undefined;
    return <p key={i}>{line.slice(0, k)}<mark className="penned">{line.slice(k, k + n)}</mark>{line.slice(k + n)}</p>;
  });
}
