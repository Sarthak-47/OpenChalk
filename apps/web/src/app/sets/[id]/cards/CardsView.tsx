"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Cite } from "@/components/Cite";
import { useGenerate } from "@/components/Generate";
import { Md } from "@/components/Md";
import { postJson } from "@/lib/client";
import type { CardRow } from "@/lib/cards";

type C = Omit<CardRow, "fsrs">;

const MASTERY_COLOR = { unfamiliar: "var(--line)", learning: "var(--warn)", familiar: "#7fb7a3", mastered: "var(--accent)" } as const;

function Back({ c }: { c: C }) {
  if (c.kind === "derivation" && c.steps?.length) {
    return (
      <ol style={{ textAlign: "left" }}>
        {c.steps.map((s, i) => <li key={i}><Md text={s} inline /></li>)}
      </ol>
    );
  }
  return <Md text={c.back} />;
}

function Front({ c }: { c: C }) {
  const label = c.kind === "cloze" ? "Fill in the blank" : c.kind === "derivation" ? "Derive, step by step" : null;
  return (
    <div>
      {label && <div className="small muted" style={{ marginBottom: 8 }}>{label}</div>}
      <Md text={c.front} />
    </div>
  );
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
      setMsg({ ok: true, text: `Imported ${j.added} card${j.added === 1 ? "" : "s"} from ${j.format}${j.skipped ? ` (${j.skipped} already here, skipped)` : ""}.` });
      setText("");
      onDone();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="card">
      <summary>Import cards from Anki, Quizlet, CSV or JSON</summary>
      <div className="stack" style={{ marginTop: 10 }}>
        <p className="small muted">
          Anki: File → Export → <em>Notes in Plain Text</em>. Quizlet: ⋯ → Export, then copy. CSV: front, back, optional tag. Imported cards start in your review queue.
        </p>
        <div className="row">
          <label className="btn" style={{ margin: 0, fontWeight: 400 }}>
            Choose file
            <input type="file" accept=".txt,.tsv,.csv,.json,text/plain" hidden disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) send(f); e.target.value = ""; }} />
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

export function CardsView({ setId, suggested, active, due, hasSources }: { setId: string; suggested: C[]; active: C[]; due: C[]; hasSources: boolean }) {
  const router = useRouter();
  const gen = useGenerate<{ added: number }>(setId);
  const [queue, setQueue] = useState(due);
  const [shown, setShown] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [done, setDone] = useState(0);

  async function setStatus(id: string, status: "active" | "rejected") {
    await postJson(`/api/cards/${id}`, { status });
    router.refresh();
  }

  async function grade(g: "again" | "hard" | "good" | "easy") {
    const card = queue[0];
    await postJson(`/api/cards/${card.id}`, { grade: g });
    setShown(false);
    setDone((d) => d + 1);
    // "Again" comes back in this session.
    setQueue((q) => (g === "again" ? [...q.slice(1), card] : q.slice(1)));
  }

  const counts = active.reduce((m, c) => ({ ...m, [c.mastery]: (m[c.mastery] ?? 0) + 1 }), {} as Record<string, number>);

  if (reviewing) {
    const card = queue[0];
    return (
      <div className="stack" style={{ maxWidth: 720, margin: "0 auto" }}>
        <div className="row between">
          <span className="muted small">{done} reviewed · {queue.length} left</span>
          <button className="ghost" onClick={() => { setReviewing(false); router.refresh(); }}>End session</button>
        </div>
        {card ? (
          <>
            <div className="card flash">
              <Front c={card} />
              {shown && (
                <div className="answer">
                  <Back c={card} />
                  {card.citation && <Cite c={card.citation} />}
                </div>
              )}
            </div>
            {!shown ? (
              <button className="primary" onClick={() => setShown(true)} autoFocus>Show answer</button>
            ) : (
              <div className="grades">
                <button onClick={() => grade("again")}>Again</button>
                <button onClick={() => grade("hard")}>Hard</button>
                <button className="primary" onClick={() => grade("good")} autoFocus>Good</button>
                <button onClick={() => grade("easy")}>Easy</button>
              </div>
            )}
          </>
        ) : (
          <div className="empty">All done for now. FSRS will bring each card back just before you would forget it.</div>
        )}
      </div>
    );
  }

  return (
    <div className="stack" style={{ maxWidth: 900 }}>
      <div className="row">
        <button className="primary" disabled={due.length === 0} onClick={() => { setQueue(due); setReviewing(true); }}>
          Review {due.length} due
        </button>
        <button disabled={gen.busy || !hasSources} onClick={async () => { const r = await gen.run({ kind: "cards" }); if (r) router.refresh(); }}>
          Suggest new cards
        </button>
        <span className="spacer" />
        {active.length > 0 && (
          <>
            <span className="small muted">Export:</span>
            <a className="btn" href={`/api/sets/${setId}/export?what=cards&format=anki`} title="Import in Anki with File → Import">Anki</a>
            <a className="btn" href={`/api/sets/${setId}/export?what=cards&format=csv`}>CSV</a>
            <a className="btn" href={`/api/sets/${setId}/export?what=cards&format=json`}>JSON</a>
          </>
        )}
      </div>
      {gen.status}
      <ImportCards setId={setId} onDone={() => router.refresh()} />

      {active.length > 0 && (
        <div className="card stack">
          <div className="row between small">
            <strong>{active.length} cards in your deck</strong>
            <span className="muted">
              {(["mastered", "familiar", "learning", "unfamiliar"] as const).map((m) => `${counts[m] ?? 0} ${m}`).join(" · ")}
            </span>
          </div>
          <div className="mastery" aria-hidden>
            {(["mastered", "familiar", "learning", "unfamiliar"] as const).map((m) => (
              <span key={m} style={{ width: `${((counts[m] ?? 0) / active.length) * 100}%`, background: MASTERY_COLOR[m] }} />
            ))}
          </div>
          <p className="small muted">“Mastered” only counts after you recall a card on several spaced days, not after one look.</p>
        </div>
      )}

      {suggested.length > 0 && (
        <section className="stack">
          <h2>Suggested cards ({suggested.length})</h2>
          <p className="muted small">Keep the ones worth remembering. Small decks you trust beat big ones you skip.</p>
          {suggested.map((c) => (
            <div key={c.id} className="card row" style={{ alignItems: "flex-start" }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="row small" style={{ marginBottom: 6 }}>
                  <span className="badge">{c.kind}</span>
                  {c.tag && <span className="badge">{c.tag}</span>}
                  {c.origin === "mistake" && <span className="badge warn">from a mistake</span>}
                  <Cite c={c.citation} />
                </div>
                <Front c={c} />
                <div className="muted"><Back c={c} /></div>
              </div>
              <div className="stack" style={{ marginTop: 0 }}>
                <button className="primary" onClick={() => setStatus(c.id, "active")}>Keep</button>
                <button className="ghost" onClick={() => setStatus(c.id, "rejected")}>Skip</button>
              </div>
            </div>
          ))}
        </section>
      )}

      {active.length === 0 && suggested.length === 0 && (
        <div className="empty">{hasSources ? "No cards yet. Click “Suggest new cards”." : "Add material on the Sources tab first."}</div>
      )}
    </div>
  );
}
