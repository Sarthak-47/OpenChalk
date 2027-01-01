import Link from "next/link";
import { notFound } from "next/navigation";
import { StartChat } from "@/app/StartChat";
import { Decks } from "@/components/Decks";
import { Icon, type IconName } from "@/components/Icon";
import { studentNow } from "@/lib/clock";
import { getDb, getStudySet, listSources } from "@/lib/db";
import { coursesFor } from "@/lib/drills/courses";
import { engineHealth } from "@/lib/math/engine";
import { mistakesOf } from "@/lib/mistakes";
import { decksOf } from "@/lib/slides";
import { peekFor, todayFor } from "@/lib/today";
import { SubjectView } from "./SubjectView";

/** Subjects where writing code is part of the exam. */
const CODED = /\b(data struct|algorithm|program|coding|python|dsa|comput|software|machine learning|deep learning|data science|artificial intel|numerical|operating sys)/i;
const TOOLS: [string, [string, IconName, string][]][] = [
  ["Practise", [["/cards", "cards", "Flashcards"], ["/quiz", "quiz", "Quiz"], ["/solve", "check", "Solve and check working"], ["/test", "test", "Written test"], ["/mistakes", "mistakes", "My mistakes"]]],
  ["Learn it", [["/live", "live", "Live lesson"], ["/tutor", "chat", "Worked examples"], ["/teach", "teach", "Teach it back"], ["/podcast", "podcast", "Podcast"]]],
  ["Read it over", [["/notes", "notes", "Notes"], ["/formulas", "formula", "Formula sheet"], ["/mindmap", "mindmap", "Mind map"], ["/sources", "sources", "All my material"]]],
  ["The exam", [["/exam", "exam", "Exam plan"], ["/gate", "gate", "GATE-style paper"], ["/viva", "viva", "Viva practice"], ["/syllabus", "syllabus", "Syllabus"], ["/map", "map", "What comes up"], ["/progress", "progress", "Progress"], ["/share", "share", "Share this subject"]]],
];

export default async function SubjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  const set = getStudySet(db, id);
  if (!set) notFound();
  const [now, engine] = await Promise.all([studentNow(), engineHealth()]);
  const today = todayFor(db, set, now);
  const courses = coursesFor(`${set.title} ${set.subject ?? ""}`);
  const made = new Set((db.prepare("SELECT kind FROM artifacts WHERE study_set_id = ?").all(id) as { kind: string }[]).map((r) => r.kind));
  const decks = decksOf(db, id);
  const wrong = mistakesOf(db, id).filter((m) => !m.fixed).length;
  const others = listSources(db, id).length - decks.length;
  const status: Record<string, string> = {
    "/cards": today.due > 0 ? `${today.due} due` : today.newCards > 0 ? `${today.newCards} new` : "",
    "/mistakes": wrong > 0 ? `${wrong} to fix` : "",
    "/notes": made.has("notes") ? "Ready" : "",
    "/formulas": made.has("formulas") ? "Ready" : "",
    "/mindmap": made.has("mindmap") ? "Ready" : "",
    "/podcast": made.has("podcast") ? "Ready" : "",
    "/exam": today.examDate ? new Date(`${today.examDate}T00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "No date yet",
  };
  return (
    <div className="start subject">
      {set.subject && <p className="muted" style={{ marginBottom: 14 }}>{set.subject}</p>}
      <SubjectView today={today} peek={peekFor(db, id, today.tasks.find((t) => t.topic)?.topic)} />
      <div style={{ marginTop: 22 }}><StartChat setId={id} stt={engine.stt} hint={`Ask about ${set.title}`} /></div>
      <h2>Your files</h2>
      {decks.length > 0 && <Decks decks={decks} />}
      <p className={decks.length ? "small" : "muted"} style={{ marginTop: 6 }}>
        {!today.hasSources && "Nothing here yet. "}
        {others > 0 && `${decks.length ? "And " : ""}${others} other file${others === 1 ? "" : "s"}, notes or links. `}
        <Link href={`/sets/${id}/sources`}>{today.hasSources ? "Add or change files" : "Add notes, slides or a past paper"}</Link>
      </p>
      <div className="tools">
        {TOOLS.map(([group, items]) => (
          <section key={group}>
            <h2>{group}</h2>
            <ul className="rows">
              {items.map(([href, icon, label]) => <li key={href}><Link href={`/sets/${id}${href}`}><Icon name={icon} /><b>{label}</b><span>{status[href]}</span></Link></li>)}
              {group === "Practise" && courses.length > 0 && <li><Link href={`/numericals?${new URLSearchParams(courses.map((c) => ["course", c]))}`}><Icon name="numericals" /><b>Numericals</b><span /></Link></li>}
              {group === "Practise" && CODED.test(`${set.title} ${set.subject ?? ""}`) && <li><Link href="/code"><Icon name="code" /><b>Code problems</b><span /></Link></li>}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
