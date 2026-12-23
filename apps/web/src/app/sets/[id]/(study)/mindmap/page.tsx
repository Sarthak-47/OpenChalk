import { getArtifact, getDb, getStudySet, listSources } from "@/lib/db";
import type { MindMap } from "@/lib/mindmap-shared";
import { MindMapView } from "./MindMapView";

export const metadata = { title: "Mind map" };

export default async function MindMapPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  return <MindMapView setId={id} title={getStudySet(db, id)?.title ?? ""} initial={getArtifact<MindMap>(db, id, "mindmap")} hasSources={listSources(db, id).length > 0} />;
}
