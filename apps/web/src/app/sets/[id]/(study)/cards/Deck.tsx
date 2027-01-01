"use client";

import { useState } from "react";
import { CardText } from "@/components/CardText";
import { Md } from "@/components/Md";
import { postJson } from "@/lib/client";
import type { CardRow } from "@/lib/cards";
import { picturesIn } from "@/lib/pictures";

type C = Omit<CardRow, "fsrs">;
const PAGE = 50;

/** Both sides of a card, to write a new one or correct an old one. */
export function CardForm({ url, card, tags, onDone, onCancel }: { url: string; card?: C; tags: string[]; onDone: () => void; onCancel?: () => void }) {
  const [front, setFront] = useState(card?.front ?? "");
  const [back, setBack] = useState(card?.back ?? "");
  const [tag, setTag] = useState(card?.tag ?? "");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ bad: boolean; text: string } | null>(null);
  const id = card?.id ?? "new";

  async function save() {
    setBusy(true);
    setNote(null);
    try {
      await postJson(url, { front, back, tag });
      if (!card) {
        setFront("");
        setBack("");
        setNote({ bad: false, text: "Added to your deck. Write the next one, or close this." });
        document.getElementById("front-new")?.focus();
      }
      onDone();
    } catch (e) {
      setNote({ bad: true, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <div>
        <label htmlFor={`front-${id}`}>Front</label>
        <textarea id={`front-${id}`} rows={2} value={front} onChange={(e) => setFront(e.target.value)} placeholder="What is the critical radius of insulation on a pipe?" />
      </div>
      <div>
        <label htmlFor={`back-${id}`}>Back</label>
        <textarea id={`back-${id}`} rows={3} value={back} onChange={(e) => setBack(e.target.value)} placeholder="$r_c = k/h$: below it, more insulation loses more heat" />
      </div>
      {(/\$[^$]+\$/.test(front + back) || picturesIn(front + back).length > 0) && <div className="card small"><CardText text={`${front}\n\n${back}`} /></div>}
      <div className="row">
        <input value={tag} onChange={(e) => setTag(e.target.value)} list={`tags-${id}`} placeholder="Topic (optional)" aria-label="Topic" />
        <datalist id={`tags-${id}`}>{tags.map((t) => <option key={t} value={t} />)}</datalist>
        <button className="primary" disabled={busy || !front.trim() || !back.trim()}>{card ? "Save" : "Add card"}</button>
        {onCancel && <button type="button" className="ghost" onClick={onCancel}>Cancel</button>}
      </div>
      <p className="small muted">Maths goes between dollar signs, as in $E = mc^2$.{card && picturesIn(card.front + card.back).length > 0 && " The part that starts with ![ is a picture: leave it, move it, or delete it."}</p>
      {note && <p className={`notice small ${note.bad ? "bad" : ""}`} role={note.bad ? "alert" : "status"}>{note.text}</p>}
    </form>
  );
}

const plainly = (c: C) => `${c.front} ${c.back} ${c.steps?.join(" ") ?? ""} ${c.tag ?? ""}`.toLowerCase();

/** Every card of the deck: search it, correct one, take one out. */
export function Deck({ cards, onChange, onRemove }: { cards: C[]; onChange: () => void; onRemove: (id: string) => void }) {
  const [find, setFind] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [show, setShow] = useState(PAGE);
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = words.length ? cards.filter((c) => { const t = plainly(c); return words.every((w) => t.includes(w)); }) : cards;
  const tags = [...new Set(cards.map((c) => c.tag).filter((t): t is string => Boolean(t)))].sort();

  return (
    <div className="stack" style={{ marginTop: 14 }}>
      <input type="search" value={find} onChange={(e) => { setFind(e.target.value); setShow(PAGE); }} placeholder="Search your cards" aria-label="Search your cards" />
      <p className="small muted" role="status">{words.length ? `${hits.length} of ${cards.length} cards` : `${cards.length} cards`}</p>
      <ul className="lines">
        {hits.slice(0, show).map((c) => (
          <li key={c.id}>
            {editing === c.id ? (
              <CardForm url={`/api/cards/${c.id}`} card={c} tags={tags} onCancel={() => setEditing(null)} onDone={() => { setEditing(null); onChange(); }} />
            ) : (
              <div className="row top">
                <div className="grow stack tight">
                  <CardText text={c.front} />
                  <div className="muted">{c.kind === "derivation" && c.steps?.length ? <ol>{c.steps.map((s, i) => <li key={i}><Md text={s} inline /></li>)}</ol> : <CardText text={c.back} />}</div>
                  {c.tag && <span className="muted small">{c.tag}</span>}
                </div>
                <div className="row">
                  {!c.occlusion && <button className="ghost small" onClick={() => setEditing(c.id)}>Edit</button>}
                  <button className="ghost danger small" onClick={() => onRemove(c.id)}>Remove</button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
      {hits.length > show && <div><button onClick={() => setShow(show + PAGE)}>Show more</button></div>}
    </div>
  );
}
