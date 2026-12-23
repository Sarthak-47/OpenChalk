"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "@/lib/client";
import type { ExamInfo } from "@/lib/exam";
import type { Triage, Verdict } from "@/lib/triage";

const GROUPS: [Verdict, string, string][] = [
  ["clear", "Learn properly", "The most marks for your time."],
  ["skim", "Skim", "Read the notes and formulas, then try one question."],
  ["skip", "Leave for now", "Come back only if everything above is done."],
  ["known", "You know these", "Your flashcard reviews keep them fresh."],
];

const hours = (m: number) => (m < 60 ? `${m} minutes` : `${Math.round(m / 30) / 2} hour${m >= 45 && m < 75 ? "" : "s"}`);

/** What to learn, skim and leave with the time that is left. */
export function ShortOfTime({ setId, info, triage }: { setId: string; info: ExamInfo; triage: Triage }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const now = info.triage ?? { follow: false, known: [] };
  const todo = triage.rows.filter((r) => r.verdict !== "known");
  const fits = todo.filter((r) => r.verdict === "clear").length;

  async function save(next: Partial<typeof now>) {
    setBusy(true);
    setError("");
    try {
      await postJson(`/api/sets/${setId}/exam`, { date: info.date, minutesPerDay: info.minutesPerDay, mockMinutes: info.mockMinutes, triage: { ...now, ...next } }, "PUT");
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="section stack">
      <h2 style={{ margin: 0 }}>{fits === todo.length ? "You have time for everything" : "What to learn, skim and leave"}</h2>
      <p className="muted">
        You have about {hours(triage.minutes)} for learning before the exam, after reviews and mock papers. That is enough to learn {fits} of {todo.length} topic{todo.length === 1 ? "" : "s"} properly.
        {!triage.mapped && " Every topic counts the same until you add past papers."}
      </p>
      {GROUPS.map(([v, title, hint]) => {
        const rows = triage.rows.filter((r) => r.verdict === v);
        if (rows.length === 0) return null;
        return (
          <div key={v}>
            <h3 className="hand triage">{title}</h3>
            <p className="small muted" style={{ margin: 0 }}>{hint}</p>
            <ul className="lines">
              {rows.map((r) => (
                <li key={r.topic} className="row between">
                  <span className="grow">
                    {r.topic}{" "}
                    <span className="small muted">
                      {[r.share !== null && (r.share > 0 ? `${Math.max(1, Math.round(r.share * 100))}% of past marks` : "not in your past papers"), r.minutes > 0 && `about ${r.minutes} min`].filter(Boolean).join(", ")}
                    </span>
                  </span>
                  {v !== "known" ? (
                    <button className="ghost small" disabled={busy} onClick={() => save({ known: [...now.known, r.topic] })} aria-label={`I know ${r.topic}`}>I know this</button>
                  ) : now.known.includes(r.topic) ? (
                    <button className="ghost small" disabled={busy} onClick={() => save({ known: now.known.filter((k) => k !== r.topic) })} aria-label={`Put ${r.topic} back`}>Put back</button>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      <label className="check">
        <input type="checkbox" checked={now.follow} disabled={busy} onChange={(e) => save({ follow: e.target.checked })} />
        Follow this in my daily plan
      </label>
      {error && <p className="notice bad small" role="alert">{error}</p>}
    </section>
  );
}
