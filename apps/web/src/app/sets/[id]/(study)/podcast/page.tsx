import { getArtifact, getDb, listSources } from "@/lib/db";
import { engineHealth } from "@/lib/math/engine";
import { normalizeFormula } from "@/lib/podcast";
import type { Podcast } from "@/lib/podcast-shared";
import { PodcastPlayer } from "./PodcastPlayer";

export const dynamic = "force-dynamic";

export const metadata = { title: "Podcast" };

export default async function PodcastPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  const engine = await engineHealth();
  const saved = getArtifact<Podcast>(db, id, "podcast");
  // Episodes saved before formula cleanup existed get it on the way out.
  const initial = saved ? { ...saved, lines: saved.lines.map((l) => ({ ...l, formula: normalizeFormula(l.formula) })) } : null;
  return <PodcastPlayer setId={id} initial={initial} hasSources={listSources(db, id).length > 0} engineTts={engine.tts} />;
}
