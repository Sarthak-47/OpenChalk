import { notFound } from "next/navigation";
import { TopBar } from "@/components/TopBar";
import { SqlLab } from "@/components/code/SqlLab";
import { Workspace } from "@/components/code/Workspace";
import { PROBLEMS, problemById } from "@/lib/code/problems";
import { isSql } from "@/lib/code/sql";
import { allWork, dueAt, getWork, isOwn } from "@/lib/code/work";
import { titleOf } from "@/lib/code/words";
import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ id: string }> };

const blank = (id: string) => (isSql(id) ? "New SQL script" : "New program");

export async function generateMetadata({ params }: Props) {
  const { id } = await params;
  const own = isOwn(id) ? getWork(getDb(), id) : undefined;
  return { title: problemById(id)?.title ?? (own ? titleOf(own.code) : blank(id)) };
}

export default async function CodeWork({ params }: Props) {
  const { id } = await params;
  const problem = problemById(id);
  if (!problem && !/^own-[\w-]{1,60}$/.test(id)) notFound();
  const db = getDb();
  const work = getWork(db, id);
  // What comes after it: the next unsolved one, of the same topic first.
  const solved = new Set(allWork(db).filter((w) => w.passed_at).map((w) => w.id));
  const at = PROBLEMS.findIndex((p) => p.id === id);
  const next = problem && [...PROBLEMS.slice(at + 1), ...PROBLEMS.slice(0, at)].find((p) => !solved.has(p.id));
  const Lab = isSql(id, problem) ? SqlLab : Workspace;
  return (
    <>
      <TopBar up={{ href: "/code", title: "Code" }} title={problem?.title ?? (work ? titleOf(work.code) : blank(id))} />
      <Lab key={id} id={id} problem={problem} saved={work?.code} solved={!!work?.passed_at} due={work && dueAt(work)} next={next && { id: next.id, title: next.title }} />
    </>
  );
}
