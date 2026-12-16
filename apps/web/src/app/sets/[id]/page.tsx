import { dueCards, masteryCounts } from "@/lib/cards";
import { getDb, listSources } from "@/lib/db";
import { FirstFive } from "./FirstFive";
import { Sources } from "./Sources";

export default async function SetPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  const sources = listSources(db, id);
  const due = dueCards(db, id).length;
  const m = masteryCounts(db, id);
  return (
    <div className="live" style={{ gridTemplateColumns: "minmax(0,1fr) 340px" }}>
      <Sources setId={id} initial={sources.map((s) => ({ id: s.id, name: s.name, kind: s.kind, chunks: s.chunks }))} />
      <aside className="stack">
        <FirstFive setId={id} disabled={sources.length === 0} />
        <div className="card stack">
          <h3>Today</h3>
          <p className="muted small">
            {due > 0 ? `${due} flashcard${due === 1 ? " is" : "s are"} due for review.` : "No cards due."} Mastered: {m.mastered} · Familiar:{" "}
            {m.familiar} · Learning: {m.learning} · New: {m.unfamiliar}
          </p>
          {due > 0 && <a className="btn primary" href={`/sets/${id}/cards`}>Review now</a>}
        </div>
      </aside>
    </div>
  );
}
