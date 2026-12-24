"use client";

import { useRef, useState } from "react";
import { Cite } from "@/components/Cite";
import { useGenerate } from "@/components/Generate";
import { Md } from "@/components/Md";
import { NeedSources, PageHead } from "@/components/PageHead";
import { postJson } from "@/lib/client";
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
  const [problem, setProblem] = useState("");
  const before = useRef<Notes | null>(null);
  const gen = useGenerate<Notes>(setId, "notes");

  const weak = notes?.sections.flatMap((s) => s.points).filter((p) => !p.citation?.verified).length ?? 0;

  function edit(si: number, pi: number, text: string) {
    if (!notes) return;
    const next = structuredClone(notes);
    next.sections[si].points[pi].text = text;
    setNotes(next);
  }

  function open(key: string) {
    before.current = notes;
    setEditing(key);
  }

  function cancel() {
    setNotes(before.current);
    setEditing(null);
  }

  async function save() {
    setProblem("");
    try {
      await postJson(`/api/sets/${setId}/artifact`, { kind: "notes", value: notes }, "PUT");
      setEditing(null);
    } catch (e) {
      setProblem(`Your change was not saved: ${(e as Error).message}`);
    }
  }

  async function write() {
    if (notes && !confirm("Write the notes again? This replaces them, with any changes you made.")) return;
    const n = await gen.run({ kind: "notes", level });
    if (n) setNotes(n);
  }

  return (
    <>
      <PageHead title="Notes" sub="Written from your material. Every point carries the quote it comes from.">
        {notes && (
          <>
            <button className="ghost" onClick={() => window.print()}>Print or PDF</button>
            <a className="btn ghost" href={`/api/sets/${setId}/export?what=notes&format=md`}>Markdown</a>
          </>
        )}
        <button className={notes ? "" : "primary"} disabled={gen.busy || !hasSources} onClick={write}>
          {notes ? "Write them again" : "Write my notes"}
        </button>
      </PageHead>
      <div className="stack">
        <div className="segmented no-print" role="group" aria-label="How deep">
          {LEVELS.map(([v, label]) => (
            <button key={v} aria-pressed={level === v} onClick={() => setLevel(v)}>{label}</button>
          ))}
        </div>
        {notes && level !== notes.level && <p className="small muted no-print">Write them again to get this version.</p>}
        {gen.status}
        {problem && <p className="notice bad small" role="alert">{problem}</p>}
        {!hasSources && <NeedSources setId={setId} what="Notes are written" />}
        {notes && (
          <>
            {Boolean(notes.missing) && <p className="notice warn small no-print">{notes.missing} part{notes.missing === 1 ? "" : "s"} of your material could not be turned into notes. Write them again to try once more.</p>}
            {weak > 0 && <p className="notice warn small no-print">{weak} point{weak === 1 ? " has" : "s have"} weak support, marked in amber: the quoted text was not found in your source. Check them before you trust them.</p>}
            <article className="paper notes">
              {notes.sections.map((s, si) => (
                <section key={si}>
                  <h2>{s.heading}</h2>
                  <ul>
                    {s.points.map((p, pi) => {
                      const key = `${si}.${pi}`;
                      return (
                        <li key={key}>
                          {editing === key ? (
                            <span className="row top">
                              <textarea value={p.text} onChange={(e) => edit(si, pi, e.target.value)} className="grow" autoFocus aria-label="Edit this point" onKeyDown={(e) => { if (e.key === "Escape") cancel(); }} />
                              <button onClick={save}>Save</button>
                              <button className="ghost" onClick={cancel}>Cancel</button>
                            </span>
                          ) : (
                            <span onDoubleClick={() => open(key)}>
                              <Md text={p.text} inline /> <Cite c={p.citation} />{" "}
                              <button className="ghost small no-print edit-point" onClick={() => open(key)} aria-label={`Edit: ${p.text.slice(0, 60)}`}>Edit</button>
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </article>
            <p className="small muted no-print">Hover a source to see the quote.</p>
          </>
        )}
      </div>
    </>
  );
}
