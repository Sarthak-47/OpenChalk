"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useGenerate } from "@/components/Generate";
import { Icon } from "@/components/Icon";
import { Md } from "@/components/Md";
import { PageHead } from "@/components/PageHead";
import { postJson } from "@/lib/client";
import { gain, OTHER, type MapRow } from "@/lib/exam-map";

interface Props {
  setId: string;
  rows: MapRow[];
  papers: { name: string; questions: number }[];
  /** Papers marked as such but not read into the map yet. */
  unread: string[];
  hasSources: boolean;
}

const NEW_TOPIC = "+new";
const pct = (n: number) => `${Math.max(1, Math.round(n * 100))}%`;

function knows(r: MapRow): string {
  return r.cards === 0 ? "No flashcards yet" : `You know ${r.cards - r.weak} of ${r.cards} cards`;
}

export function MapView({ setId, rows, papers, unread, hasSources }: Props) {
  const router = useRouter();
  const gen = useGenerate(setId, "map");
  const base = `/sets/${setId}`;
  const build = async () => {
    if (await gen.run({ kind: "exammap" })) router.refresh();
  };
  const move = async (q: MapRow["questions"][number], to: string) => {
    const topic = to === NEW_TOPIC ? prompt("Name the topic")?.trim() : to;
    if (!topic) return;
    await postJson(`/api/sets/${setId}/map`, { sourceId: q.sourceId, index: q.index, topic }, "PATCH");
    router.refresh();
  };
  const top = rows.filter((r) => r.topic !== OTHER && gain(r) > 0).sort((a, b) => gain(b) - gain(a))[0];
  const max = Math.max(...rows.map((r) => r.share), 0.01);
  const unprinted = rows.some((r) => r.questions.some((q) => q.marks === null));

  return (
    <>
      <PageHead title="Exam map" sub="What past papers ask about, how many marks it carries, and how well you know it.">
        {papers.length > 0 && unread.length === 0 && <button disabled={gen.busy} onClick={build}>Sort topics again</button>}
      </PageHead>
      <div className="stack read">
        {gen.status}
        {papers.length === 0 && unread.length === 0 && (
          <div className="empty">
            <p>
              {hasSources
                ? "Add your past papers under Sources, or tick Past paper next to any that are already there."
                : "Add two or three past papers. PDFs, scans and photos all work."}
            </p>
            <Link className="btn primary" href={`${base}/sources`}>{hasSources ? "Go to Sources" : "Add past papers"}</Link>
          </div>
        )}
        {unread.length > 0 && !gen.busy && (
          <div className="notice stack">
            <p>{unread.length === 1 ? `${unread[0]} is` : `${unread.length} papers are`} ready to be read{papers.length > 0 ? " into your map" : ""}.</p>
            <div><button className="primary" onClick={build}>{papers.length > 0 ? "Update the map" : "Build my exam map"}</button></div>
          </div>
        )}

        {rows.length > 0 && (
          <>
            {top && (
              <section className="next solo">
                <div className="next-text">
                  <h2>Most to gain: {top.topic}</h2>
                  <p>
                    About {pct(top.share)} of the marks{papers.length > 1 ? `, in ${top.papers} of ${papers.length} papers` : ""}. {knows(top)}.
                  </p>
                  <Link className="btn primary" href={`${base}/live?topic=${encodeURIComponent(top.topic)}`}><Icon name="play" /> Learn it with the live tutor</Link>
                </div>
              </section>
            )}
            <ul className="lines exam-map">
              {rows.map((r) => (
                <li key={r.topic}>
                  <details>
                    <summary>
                      <span className="map-name">{r.topic}</span>
                      <span className="map-share nums">{pct(r.share)}</span>
                      <span className="map-bar" aria-hidden="true"><span style={{ width: `${(r.share / max) * 100}%` }} /></span>
                      <span className="small muted">
                        {papers.length > 1 && `In ${r.papers} of ${papers.length} papers. `}{r.topic !== OTHER && `${knows(r)}.`}
                      </span>
                    </summary>
                    <p className="small muted" style={{ marginTop: 14 }}>If a question is under the wrong topic, pick the right one below it.</p>
                    <ol className="map-questions">
                      {r.questions.map((q, i) => (
                        <li key={i}>
                          <Md text={q.text} />
                          <p className="small muted">
                            {q.paper}, question {q.number}{q.marks !== null && `, ${q.marks} mark${q.marks === 1 ? "" : "s"}`}
                          </p>
                          <select className="small" value={r.topic} onChange={(e) => move(q, e.target.value)} aria-label={`Topic of question ${q.number}`}>
                            {rows.map((o) => <option key={o.topic} value={o.topic}>{o.topic}</option>)}
                            <option value={NEW_TOPIC}>A new topic…</option>
                          </select>
                        </li>
                      ))}
                    </ol>
                    {r.topic !== OTHER && <Link className="btn" href={`${base}/live?topic=${encodeURIComponent(r.topic)}`}>Learn it with the live tutor</Link>}
                  </details>
                </li>
              ))}
            </ul>
            <p className="small muted">
              From {papers.reduce((n, p) => n + p.questions, 0)} questions in {papers.length} paper{papers.length === 1 ? "" : "s"}. Percentages are shares of the marks on offer, with every paper counting equally.
              {unprinted && " Questions without printed marks count as an average question."}
              {papers.length === 1 ? " One paper is not a pattern: add two or three more." : " Past papers show what has been asked, not what will be."}
            </p>
          </>
        )}
      </div>
    </>
  );
}
