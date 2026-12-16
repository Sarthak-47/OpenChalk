"use client";

import { useState } from "react";
import { Cite } from "@/components/Cite";
import { useGenerate } from "@/components/Generate";
import { Md } from "@/components/Md";
import type { NoteLevel, Notes } from "@/lib/generate";

const LEVELS: [NoteLevel, string][] = [
  ["missed", "I missed class"],
  ["standard", "Standard"],
  ["exam", "Exam depth"],
];

export function NotesView({ setId, initial, hasSources }: { setId: string; initial: Notes | null; hasSources: boolean }) {
  const [notes, setNotes] = useState(initial);
  const [level, setLevel] = useState<NoteLevel>(initial?.level ?? "standard");
  const [editing, setEditing] = useState<string | null>(null);
  const gen = useGenerate<Notes>(setId);

  const weak = notes?.sections.flatMap((s) => s.points).filter((p) => !p.citation?.verified).length ?? 0;

  function edit(si: number, pi: number, text: string) {
    if (!notes) return;
    const next = structuredClone(notes);
    next.sections[si].points[pi].text = text;
    setNotes(next);
  }

  async function save() {
    setEditing(null);
    await fetch(`/api/sets/${setId}/artifact`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "notes", value: notes }) });
  }

  return (
    <div className="stack" style={{ maxWidth: 900 }}>
      <div className="row">
        <span className="small muted">Level:</span>
        {LEVELS.map(([v, label]) => (
          <button key={v} className={level === v ? "primary" : ""} onClick={() => setLevel(v)}>{label}</button>
        ))}
        <span className="spacer" />
        <button className="primary" disabled={gen.busy || !hasSources} onClick={async () => { const n = await gen.run({ kind: "notes", level }); if (n) setNotes(n); }}>
          {notes ? "Regenerate notes" : "Generate notes"}
        </button>
        {notes && (
          <>
            <a className="btn" href={`/api/sets/${setId}/export?what=notes&format=md`}>Markdown</a>
            <button onClick={() => window.print()}>PDF</button>
          </>
        )}
      </div>
      {gen.status}
      {!hasSources && <div className="empty">Add material on the Sources tab first.</div>}
      {notes && (
        <>
          {weak > 0 && <p className="notice warn small">{weak} point{weak === 1 ? " has" : "s have"} weak support (amber): the quoted text was not found in your source. Check them before you trust them.</p>}
          <article className="card notes">
            {notes.sections.map((s, si) => (
              <section key={si}>
                <h2>{s.heading}</h2>
                <ul>
                  {s.points.map((p, pi) => {
                    const key = `${si}.${pi}`;
                    return (
                      <li key={key}>
                        {editing === key ? (
                          <span className="row" style={{ alignItems: "flex-start" }}>
                            <textarea value={p.text} onChange={(e) => edit(si, pi, e.target.value)} style={{ flex: 1 }} autoFocus />
                            <button onClick={save}>Save</button>
                          </span>
                        ) : (
                          <span onDoubleClick={() => setEditing(key)} title="Double-click to edit">
                            <Md text={p.text} inline /> <Cite c={p.citation} />
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </article>
          <p className="small muted">Double-click any point to edit it. Hover a source chip to see the quote it comes from.</p>
        </>
      )}
    </div>
  );
}
