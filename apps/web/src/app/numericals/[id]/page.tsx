import { notFound } from "next/navigation";
import { DrillRoom } from "@/components/drills/DrillRoom";
import { TopBar } from "@/components/TopBar";
import { getDb } from "@/lib/db";
import { DRILLS, drillById } from "@/lib/drills";
import { allTries, freshNumber, levelFor, pickNext } from "@/lib/drills/tries";
import type { Level } from "@/lib/drills/types";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: Props) {
  return { title: drillById((await params).id)?.title ?? "Numericals" };
}

export default async function DrillPage({ params, searchParams }: Props) {
  const drill = drillById((await params).id);
  if (!drill) notFound();
  const { mix, level: l, q } = await searchParams;
  const tries = allTries(getDb()), mine = tries.get(drill.id) ?? [];
  // A question can be shared by its address: ?level=2&q=14.
  const level = (/^[123]$/.test(String(l)) ? Number(l) : levelFor(mine)) as Level;
  const number = /^[1-9]\d{0,8}$/.test(String(q)) ? Number(q) : freshNumber(mine, level);
  const next = mix ? pickNext(DRILLS.filter((d) => d.course === drill.course).map((d) => d.id), tries, drill.id) : undefined;
  return (
    <>
      <TopBar up={{ href: "/numericals", title: "Numericals" }} title={drill.title} />
      <DrillRoom key={`${drill.id}-${mine.length}`} id={drill.id} level={level} number={number} fresh={[1, 2, 3].map((x) => freshNumber(mine, x as Level))} past={mine.slice(-10).map((t) => !!t.correct)} next={next} />
    </>
  );
}
