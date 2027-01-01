import { getArtifact, getDb, listSources } from "@/lib/db";
import { viewOf, type GatePaper } from "@/lib/gate";
import { GateRoom } from "./GateRoom";

export const metadata = { title: "GATE-style paper" };

export default async function GatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  const saved = getArtifact<GatePaper>(db, id, "gate");
  return <GateRoom setId={id} initial={saved ? viewOf(saved) : null} hasSources={listSources(db, id).length > 0} />;
}
