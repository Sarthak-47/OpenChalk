import Link from "next/link";
import { Icon } from "@/components/Icon";
import { TopBar } from "@/components/TopBar";
import { PROBLEMS } from "@/lib/code/problems";
import { allWork, dueAt, isOwn } from "@/lib/code/work";
import { titleOf } from "@/lib/code/words";
import { getDb } from "@/lib/db";
import { NewProgram } from "./NewProgram";
import { ProblemList, type Row } from "./ProblemList";

export const dynamic = "force-dynamic";
export const metadata = { title: "Code" };

export default function CodePage() {
  const work = allWork(getDb());
  const own = work.filter((w) => isOwn(w.id));
  const done = new Map(work.filter((w) => !isOwn(w.id)).map((w) => [w.id, w]));
  const rows: Row[] = PROBLEMS.map((p) => {
    const w = done.get(p.id);
    return { id: p.id, title: p.title, topic: p.topic, level: p.level, state: w?.passed_at ? "solved" : w ? "started" : "", due: w ? dueAt(w) : null };
  });
  return (
    <>
      <TopBar title="OpenChalk" heading={false} />
      <main className="start code-home" id="main" tabIndex={-1} style={{ paddingTop: 10 }}>
        <h1>Code</h1>
        <p className="lead">Write Python or SQL and watch it run on the board, one step at a time. Or practise the problems your courses and interviews ask for, each with tests and hints.</p>
        <div className="row"><NewProgram /></div>
        {own.length > 0 && (
          <section>
            <h2>Your programs</h2>
            <ul className="rows">
              {own.slice(0, 30).map((w) => <li key={w.id}><Link href={`/code/${w.id}`}><Icon name="code" /><b>{titleOf(w.code)}</b><span>{new Date(w.updated_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span></Link></li>)}
            </ul>
          </section>
        )}
        <ProblemList rows={rows} />
      </main>
    </>
  );
}
