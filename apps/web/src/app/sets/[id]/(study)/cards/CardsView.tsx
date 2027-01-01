"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Cite } from "@/components/Cite";
import { useGenerate } from "@/components/Generate";
import { Icon } from "@/components/Icon";
import { Occluded } from "@/components/Occluded";
import { Md } from "@/components/Md";
import { NeedSources, PageHead } from "@/components/PageHead";
import { Meter } from "@/components/Meter";
import { postJson } from "@/lib/client";
import type { CardRow } from "@/lib/cards";
import { CardText } from "@/components/CardText";
import { CardForm, Deck } from "./Deck";

type C = Omit<CardRow, "fsrs">;

const LEVELS = [["mastered", "Mastered"], ["familiar", "Familiar"], ["learning", "Learning"], ["unfamiliar", "New"]] as const;
const GRADES = [["again", "Again", "forgot it"], ["hard", "Hard", "just got there"], ["good", "Good", "recalled it"], ["easy", "Easy", "instantly"]] as const;

function Back({ c }: { c: C }) {
  if (c.kind === "derivation" && c.steps?.length) {
    return (
      <ol>
        {c.steps.map((s, i) => <li key={i}><Md text={s} inline /></li>)}
      </ol>
    );
  }
  return <CardText text={c.back} />;
}

function Front({ c, big = false, open = false }: { c: C; big?: boolean; open?: boolean }) {
  if (c.occlusion) {
    return (
      <div className="stack tight">
        <p className="muted">{c.front}. What is under the yellow cover?</p>
        <Occluded o={c.occlusion} title={c.front} open={open} />
      </div>
    );
  }
  const label = c.kind === "cloze" ? "Fill in the blank" : c.kind === "derivation" ? "Derive, step by step" : null;
  return (
    <div>
      {label && <p className="small muted">{label}</p>}
      <CardText className={big ? "front" : ""} text={c.front} />
    </div>
  );
}

interface Outcome { format: string; added: number; skipped: number; over: number; pictures?: number; learned?: number; suspended?: number; empty?: number; unseen?: number }
const many = (n: number, what: string) => `${n.toLocaleString("en")} ${what}${n === 1 ? "" : "s"}`;
/** What an import brought, and everything it left out. */
function outcome(j: Outcome): string {
  return [
    `Imported ${many(j.added, "card")} from ${j.format}${j.pictures && j.added ? `, with ${many(j.pictures, "picture")}` : ""}${j.skipped ? ` (${j.skipped} already here, skipped)` : ""}.`,
    j.learned && `${many(j.learned, "card")} ${j.learned === 1 ? "keeps its" : "keep their"} progress from Anki.`,
    j.suspended && `Left out: ${many(j.suspended, "card")} you had suspended.`,
    j.empty && `Left out: ${many(j.empty, "card")} with nothing to ask or to show.`,
    j.unseen && `${many(j.unseen, "picture")} could not be shown, so the cards name ${j.unseen === 1 ? "it" : "them"} in words.`,
    j.over && `The file has ${j.over} more than one import takes: put those in a second file.`,
  ].filter(Boolean).join(" ");
}

function ImportCards({ setId, onDone }: { setId: string; onDone: () => void }) {
  const [text, setText] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function send(file?: File) {
    const form = new FormData();
    if (file) form.append("file", file);
    else form.append("text", text);
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/sets/${setId}/cards/import`, { method: "POST", body: form });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? "Import failed.");
      setMsg({ ok: true, text: outcome(j) });
      setText("");
      onDone();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <details>
      <summary>Import from Anki, Quizlet, CSV or JSON</summary>
      <div className="stack" style={{ marginTop: 14 }}>
        <p className="small muted">
          From Anki, choose a deck file (<em>.apkg</em>): one you downloaded, or your own from File, Export. Pictures, fill-in cards and covered pictures come along, and so does your progress if you tick <em>Include scheduling information</em>. In Quizlet choose Export from the menu and copy the text. A CSV needs front, back and an optional tag.
        </p>
        <div className="row">
          <label className="btn file-btn">
            <Icon name="upload" /> Choose a file
            <input type="file" accept=".apkg,.colpkg,.txt,.tsv,.csv,.json,text/plain" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) send(f); e.target.value = ""; }} />
          </label>
          {busy && <span className="spinner" />}
        </div>
        <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder={"Or paste cards, one per line:\nOhm's law\tV = IR\nKCL\tCurrents into a node sum to zero"} rows={4} />
        <div className="row">
          <button disabled={busy || !text.trim()} onClick={() => send()}>Import pasted cards</button>
        </div>
        {msg && <p className={`notice small ${msg.ok ? "" : "bad"}`}>{msg.text}</p>}
      </div>
    </details>
  );
}

interface Counts {
  /** Reviews that are due now, and those that will be later today. */
  ready: number;
  later: number;
  fresh: number;
}
function standing({ ready, later, fresh }: Counts): string {
  const parts = [ready && `${ready} to review now`, later && `${later} later today`, fresh && `${fresh} new`].filter(Boolean);
  return parts.length ? `${parts.join(", ")}.` : "Nothing to review today.";
}

/** `due` is one sitting: reviews first, then a few new ones. */
export function CardsView({ setId, suggested, active, due, counts, hasSources }: { setId: string; suggested: C[]; active: C[]; due: C[]; counts: Counts; hasSources: boolean }) {
  const toReview = due.filter((c) => c.mastery !== "unfamiliar").length;
  const router = useRouter();
  const gen = useGenerate<{ added: number }>(setId, "cards");
  const [queue, setQueue] = useState(due);
  const [shown, setShown] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [done, setDone] = useState(0);
  const [problem, setProblem] = useState("");
  const [removed, setRemoved] = useState<C | null>(null);
  const saving = useRef(false);

  async function setStatus(id: string, status: "active" | "rejected") {
    setProblem("");
    try {
      await postJson(`/api/cards/${id}`, { status });
      router.refresh();
    } catch (e) {
      setProblem((e as Error).message);
    }
  }

  async function grade(g: "again" | "hard" | "good" | "easy") {
    const card = queue[0];
    if (!card || saving.current) return; // two quick presses grade one card
    saving.current = true;
    setProblem("");
    try {
      await postJson(`/api/cards/${card.id}`, { grade: g });
      setShown(false);
      setDone((d) => d + 1);
      // "Again" comes back in this session.
      setQueue((q) => (q[0]?.id !== card.id ? q : g === "again" ? [...q.slice(1), card] : q.slice(1)));
    } catch (e) {
      setProblem(`That grade was not saved: ${(e as Error).message} Try again.`);
    } finally {
      saving.current = false;
    }
  }

  /** Take the card on screen out of the deck, for good or until Undo. */
  async function remove() {
    const card = queue[0];
    if (!card || saving.current) return;
    saving.current = true;
    setProblem("");
    try {
      await postJson(`/api/cards/${card.id}`, { status: "rejected" });
      setShown(false);
      setRemoved(card);
      setQueue((q) => q.filter((c) => c.id !== card.id));
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      saving.current = false;
    }
  }

  async function undo() {
    if (!removed) return;
    try {
      await postJson(`/api/cards/${removed.id}`, { status: "active" });
      setShown(false);
      setQueue((q) => [removed, ...q]);
      setRemoved(null);
    } catch (e) {
      setProblem((e as Error).message);
    }
  }

  // Space shows the answer; 1 to 4 grade it.
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    keys.current = (e) => {
      if (!reviewing || !queue[0] || e.repeat || e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).closest("input, textarea, a, select")) return;
      if (!shown && e.code === "Space") {
        e.preventDefault();
        setShown(true);
      } else if (shown && GRADES[Number(e.key) - 1]) void grade(GRADES[Number(e.key) - 1][0]);
    };
  });
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  if (reviewing) {
    const card = queue[0];
    return (
      <div className="review stack">
        <div className="row between">
          <span className="muted">{done} reviewed, {queue.length} left</span>
          <button className="ghost" onClick={() => { setReviewing(false); router.refresh(); }}>End session</button>
        </div>
        {problem && <p className="notice bad small" role="alert">{problem}</p>}
        {removed && <p className="small" role="status">Card removed from your deck. <button className="ghost" onClick={undo}>Undo</button></p>}
        {card ? (
          <>
            <div className="flash" key={`${card.id}-${done}`}>
              <Front c={card} big open={shown} />
              {shown && (
                <div className="answer">
                  <Back c={card} />
                  {card.tag && <p className="small muted" style={{ marginTop: 12 }}>{card.tag}</p>}
                  {card.citation && <p style={{ marginTop: 16 }}><Cite c={card.citation} /></p>}
                </div>
              )}
            </div>
            {!shown ? (
              <div className="row" style={{ justifyContent: "center" }}>
                <button className="primary" onClick={() => setShown(true)}>Show the answer</button>
              </div>
            ) : (
              <div className="grades">
                {GRADES.map(([g, label, hint]) => (
                  <button key={g} className={g === "good" ? "primary" : ""} onClick={() => grade(g)}>{label}<small>{hint}</small></button>
                ))}
              </div>
            )}
            <p style={{ textAlign: "center" }}><button className="ghost small" onClick={remove}>Remove this card</button></p>
            <p className="small muted" style={{ textAlign: "center" }}>{shown ? "Keys 1 to 4 grade the card." : "Say it aloud first, then press Space."}</p>
          </>
        ) : (
          <div className="empty">
            <p>All done for now. Each card comes back just before you would forget it.</p>
            <button className="primary" onClick={() => { setReviewing(false); router.refresh(); }}>Back to your deck</button>
          </div>
        )}
      </div>
    );
  }

  return (
    <>
      <PageHead title="Flashcards" sub={active.length > 0 ? `${active.length} card${active.length === 1 ? "" : "s"} in your deck. ${standing(counts)}` : "A small deck you trust beats a big one you skip."}>
        <button className={due.length ? "" : "primary"} disabled={gen.busy || !hasSources} onClick={async () => { const r = await gen.run({ kind: "cards" }); if (r) router.refresh(); }}>
          Suggest new cards
        </button>
        {due.length > 0 && (
          <button className="primary" onClick={() => { setQueue(due); setDone(0); setReviewing(true); }}>
            <Icon name="play" /> {toReview > 0 ? `Review ${toReview}${due.length > toReview ? `, learn ${due.length - toReview}` : ""}` : `Learn ${due.length} new`}
          </button>
        )}
      </PageHead>
      <div className="stack read">
        {gen.status}
        {problem && <p className="notice bad small" role="alert">{problem}</p>}
        {active.length === 0 && suggested.length === 0 && (hasSources ? <div className="empty"><p>No cards yet. Ask for suggestions, then keep only the ones worth remembering.</p></div> : <NeedSources setId={setId} what="Flashcards are made" />)}
      </div>

      {suggested.length > 0 && (
        <section className="section read" style={{ marginTop: 8 }}>
          <h2>{suggested.length} suggested. Keep the ones worth remembering.</h2>
          <ul className="lines">
            {suggested.map((c) => (
              <li key={c.id} className="row top">
                <div className="grow stack tight">
                  <Front c={c} />
                  <div className="muted"><Back c={c} /></div>
                  <div className="row small">
                    {c.tag && <span className="muted">{c.tag}</span>}
                    {c.origin === "mistake" && <span className="badge warn">from a mistake</span>}
                    <Cite c={c.citation} />
                  </div>
                </div>
                <div className="row">
                  <button className="ghost" onClick={() => setStatus(c.id, "rejected")}>Skip</button>
                  <button onClick={() => setStatus(c.id, "active")}><Icon name="check" /> Keep</button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {active.length > 0 && (
        <section className="section read stack">
          <h2>How well you know them</h2>
          <ul className="topics">
            {LEVELS.map(([m, label]) => {
              const n = active.filter((c) => c.mastery === m).length;
              return (
                <li key={m}>
                  <span>{label}</span>
                  <Meter done={n} total={active.length} label={`${n} of ${active.length} cards`} />
                </li>
              );
            })}
          </ul>
          <p className="small muted">A card counts as mastered only after you recall it on several spaced days, not after one look.</p>
        </section>
      )}

      <section className="section read stack">
        <h2>Your own cards</h2>
        <details>
          <summary>Write a card</summary>
          <div style={{ marginTop: 14 }}>
            <CardForm url={`/api/sets/${setId}/cards`} tags={[...new Set(active.flatMap((c) => c.tag ?? []))]} onDone={() => router.refresh()} />
          </div>
        </details>
        {active.length > 0 && (
          <details>
            <summary>See, search and edit your deck</summary>
            <Deck cards={active} onChange={() => router.refresh()} onRemove={(id) => void setStatus(id, "rejected")} />
          </details>
        )}
      </section>

      <section className="section read stack">
        <h2>Bring cards in, take them out</h2>
        <div className="row">
          <Link className="btn" href={`/sets/${setId}/cards/picture`}><Icon name="picture" /> Make cards from a diagram</Link>
        </div>
        {active.length > 0 && (
          <div className="row">
            <span>Export to</span>
            <a className="btn" href={`/api/sets/${setId}/export?what=cards&format=anki`} title="A deck file for Anki, with pictures and progress. Open it, or use File, then Import">Anki</a>
            <a className="btn" href={`/api/sets/${setId}/export?what=cards&format=csv`}>CSV</a>
            <a className="btn" href={`/api/sets/${setId}/export?what=cards&format=json`}>JSON</a>
            {active.some((c) => c.occlusion) && <span className="small muted">Picture cards stay out of Anki and CSV files.</span>}
          </div>
        )}
        <ImportCards setId={setId} onDone={() => router.refresh()} />
      </section>
    </>
  );
}
