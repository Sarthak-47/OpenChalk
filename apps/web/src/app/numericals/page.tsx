import Link from "next/link";
import { Icon } from "@/components/Icon";
import { TopBar } from "@/components/TopBar";
import { getDb } from "@/lib/db";
import { DRILLS } from "@/lib/drills";
import { allTries, pickNext, standing } from "@/lib/drills/tries";
import { DrillList, type Row } from "./DrillList";

export const dynamic = "force-dynamic";
export const metadata = { title: "Numericals" };

export default async function NumericalsPage({ searchParams }: { searchParams: Promise<{ course?: string | string[] }> }) {
  const asked = [(await searchParams).course ?? []].flat();
  const tries = allTries(getDb());
  const courses = [...new Set(DRILLS.map((d) => d.course))], wanted = courses.filter((c) => asked.includes(c)), here = wanted.length ? wanted : courses;
  const rows: Row[] = DRILLS.filter((d) => here.includes(d.course)).map((d) => ({ id: d.id, title: d.title, about: d.about, course: d.course, ...standing(tries.get(d.id) ?? []) }));
  const mixes = Object.fromEntries(here.map((c) => [c, pickNext(rows.filter((r) => r.course === c).map((r) => r.id), tries)!]));
  return (
    <>
      <TopBar title="OpenChalk" heading={false} />
      <main className="start code-home" id="main" tabIndex={-1} style={{ paddingTop: 10 }}>
        <h1>Numericals</h1>
        <p className="lead">Exam questions with new numbers every time. Each is marked at once, tells you where a wrong answer came from, and is worked out on the board step by step. A program does the maths, not AI, so you can trust the answers.</p>
        {wanted.length > 0 && <p><Link href="/numericals"><Icon name="back" /> All courses</Link></p>}
        <DrillList rows={rows} mixes={mixes} />
      </main>
    </>
  );
}
