"use client";

import Link from "next/link";
import { useState } from "react";
import { PageHead } from "@/components/PageHead";
import { postJson } from "@/lib/client";
import type { TopicRow, UnitRows } from "@/lib/syllabus";
import { readSyllabus, writeSyllabus } from "@/lib/syllabus-text";

const EXAMPLE = `Unit 1: DC circuits (8 hours)
Ohm's law, Kirchhoff's laws, mesh and nodal analysis, Thevenin's theorem

Unit 2: AC circuits (10 hours)
Phasors, impedance, resonance, power factor`;

const s = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function SyllabusView({ setId, initial, text: saved, sources }: { setId: string; initial: UnitRows[]; text: string; sources: { id: string; name: string }[] }) {
  const [rows, setRows] = useState(initial);
  const [editing, setEditing] = useState(!initial.length);
  const [text, setText] = useState(saved);
  const [only, setOnly] = useState<"all" | "none" | "left">("all");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function post<T>(body: object): Promise<T | null> {
    setError("");
    setBusy(true);
    try {
      return await postJson<T>(`/api/sets/${setId}/syllabus`, body);
    } catch (e) {
      setError((e as Error).message);
      return null;
    } finally {
      setBusy(false);
    }
  }

  const topics = rows.flatMap((u) => u.topics);
  const count = (...states: TopicRow["state"][]) => topics.filter((t) => states.includes(t.state)).length;
  const missing = count("none");
  const shown = (t: TopicRow) => only === "all" || (only === "none" ? t.state === "none" : t.state !== "known");
  const found = editing && text.trim() ? readSyllabus(text) : [];

  return (
    <>
      <PageHead title="Syllabus" sub="What the course asks for, what you have on each topic, and how much of it you know.">
        {!editing && <button onClick={() => { setText(writeSyllabus(rows.map((u) => ({ ...u, topics: u.topics.map((t) => t.topic) })))); setEditing(true); }}>Change</button>}
      </PageHead>
      <div className="read stack">
        {editing && (
          <form
            className="card stack"
            onSubmit={async (e) => {
              e.preventDefault();
              const r = await post<{ rows: UnitRows[] }>({ action: "save", text });
              if (!r) return;
              setRows(r.rows);
              setEditing(false);
            }}
          >
            <div>
              <label htmlFor="syllabus">Paste it as it is printed</label>
              <textarea id="syllabus" rows={12} value={text} onChange={(e) => setText(e.target.value)} placeholder={EXAMPLE} maxLength={60_000} />
            </div>
            {sources.length > 0 && !rows.length && (
              <div>
                <label htmlFor="from">Or take it from a file you added</label>
                <select id="from" value="" disabled={busy} onChange={async (e) => { const r = await post<{ text: string }>({ action: "read", sourceId: e.target.value }); if (r) setText(r.text); }}>
                  <option value="">Choose a file</option>
                  {sources.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select>
              </div>
            )}
            {text.trim() && <p className="small muted" aria-live="polite">{found.length ? `Reads as ${s(found.length, "unit")} with ${s(found.reduce((n, u) => n + u.topics.length, 0), "topic")}. You can correct them afterwards.` : "No topics found yet. Write them one on a line, or between commas."}</p>}
            <div className="row">
              <button className="primary" disabled={busy || !found.length}>{busy && <span className="spinner" />} Save the syllabus</button>
              {rows.length > 0 && <button type="button" className="ghost" onClick={() => setEditing(false)}>Cancel</button>}
            </div>
          </form>
        )}
        {error && <p className="notice bad small" role="alert">{error}</p>}

        {!editing && (
          <>
            <div className="figures">
              <div className="figure"><b>{count("known")} of {topics.length}</b><span>topics known</span></div>
              <div className="figure"><b>{count("learning", "material")}</b><span>to learn from your material</span></div>
              <div className="figure"><b>{missing}</b><span>with nothing on them yet</span></div>
            </div>
            {missing > 0 && <p className="small">{sources.length ? "Topics are looked up by their words, so one under another name can be missed. Tick it when you know it." : "Nothing is added to this subject yet."} <Link href={`/sets/${setId}/sources`}>Add notes or slides</Link></p>}
            <div className="segmented" role="group" aria-label="Which topics">
              <button aria-pressed={only === "all"} onClick={() => setOnly("all")}>All</button>
              <button aria-pressed={only === "left"} onClick={() => setOnly("left")}>Not known yet</button>
              <button aria-pressed={only === "none"} onClick={() => setOnly("none")}>Nothing on them</button>
            </div>
            {!topics.some(shown) && <p className="muted">None.</p>}
            {rows.filter((u) => u.topics.some(shown)).map((u, i) => {
              const ok = u.topics.filter((t) => t.state === "known").length;
              return (
                <section key={i} className="unit">
                  <div className="row between"><h2>{u.title}</h2><span className="small muted">{u.hours ? `${s(u.hours, "hour")}, ` : ""}{ok} of {u.topics.length} known</span></div>
                  <div className="pieces" aria-hidden="true">{u.topics.map((t) => <i key={t.topic} data-state={t.state} />)}</div>
                  <ul className="lines">
                    {u.topics.filter(shown).map((t) => (
                      <li key={t.topic} className="row between">
                        <label className="check grow">
                          <input type="checkbox" checked={t.state === "known"} disabled={busy || (t.state === "known" && !t.ticked)} onChange={async (e) => { const r = await post<{ rows: UnitRows[] }>({ action: "tick", topic: t.topic, known: e.target.checked }); if (r) setRows(r.rows); }} />
                          <span>{t.topic}<span className="small muted block">{t.ticked ? "You said you know it" : t.cards ? `You know ${t.known} of ${s(t.cards, "card")}` : t.at ? `${t.at.source}${t.at.locator ? `, ${t.at.locator}` : ""}` : "Nothing on it yet"}</span></span>
                        </label>
                        {t.state !== "known" && t.state !== "none" && <Link className="btn small" href={`/sets/${setId}/${t.state === "learning" ? "quiz" : "live"}?topic=${encodeURIComponent(t.topic)}`}>{t.state === "learning" ? "Quiz me" : "Learn it"}</Link>}
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </>
        )}
      </div>
    </>
  );
}
