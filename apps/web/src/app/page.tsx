import Link from "next/link";
import { dueCards } from "@/lib/cards";
import { getDb, listSources, listStudySets } from "@/lib/db";
import { PROVIDERS } from "@/lib/llm/providers";
import { getProviderConfig } from "@/lib/settings";
import { DemoButton } from "./DemoButton";
import { NewSetForm } from "./NewSetForm";

export const dynamic = "force-dynamic";

export default function Home() {
  const db = getDb();
  const sets = listStudySets(db);
  const cfg = getProviderConfig(db);
  return (
    <main className="page stack">
      <div className="row between">
        <div>
          <h1>Your study sets</h1>
          <p className="muted">
            One set per subject or topic. Add your notes, slides and past papers, then learn with notes, flashcards, quizzes and a tutor
            that talks and draws.
          </p>
        </div>
        <Link href="/settings" className="badge" title="Change in Settings">
          Model: {PROVIDERS[cfg.provider].label} · {cfg.model}
        </Link>
      </div>
      <NewSetForm />
      {sets.length === 0 ? (
        <div className="empty stack" style={{ alignItems: "center" }}>
          <p style={{ margin: 0 }}>No study sets yet. Create one above, for example “Network Theory” or “Thermodynamics”.</p>
          <p className="small muted" style={{ margin: 0 }}>Or look around first with a ready-made set on DC circuits: notes, flashcards, the tutor and the podcast all work on it.</p>
          <DemoButton primary />
        </div>
      ) : (
        <div className="grid">
          {sets.map((s) => {
            const n = listSources(db, s.id).length;
            const due = dueCards(db, s.id).length;
            return (
              <Link key={s.id} href={`/sets/${s.id}`} className="card link">
                <h3>{s.title}</h3>
                <p className="muted small">{s.subject || "No subject"}</p>
                <div className="row small">
                  <span className="badge">{n} source{n === 1 ? "" : "s"}</span>
                  {due > 0 && <span className="badge warn">{due} card{due === 1 ? "" : "s"} due</span>}
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </main>
  );
}
