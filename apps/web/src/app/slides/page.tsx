import Link from "next/link";
import { Decks } from "@/components/Decks";
import { TopBar } from "@/components/TopBar";
import { getDb } from "@/lib/db";
import { allDecks } from "@/lib/slides";

export const dynamic = "force-dynamic";
export const metadata = { title: "Go through my slides" };

export default function SlidesPage() {
  const sets = allDecks(getDb());
  return (
    <>
      <TopBar title="New chat" heading={false} />
      <main className="start" id="main" tabIndex={-1} style={{ paddingTop: 10 }}>
        <h1>Which slides?</h1>
        <p className="lead">The tutor goes through them with you one at a time, marking what matters. PDFs show as your lecturer made them. PowerPoint files show their words only, so save those as PDF if you want the pictures too.</p>
        {sets.map((s) => (
          <section key={s.id}>
            <h2>{s.title}</h2>
            {s.decks.length > 0 ? <Decks decks={s.decks} /> : <p className="muted">No slides here yet.</p>}
            <p className="small" style={{ marginTop: 6 }}><Link href={`/sets/${s.id}/sources`}>Add slides to {s.title}</Link></p>
          </section>
        ))}
        {sets.length === 0 && <Link className="btn primary" href="/">Start a subject first</Link>}
      </main>
    </>
  );
}
