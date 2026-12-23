import { getDb, listSources } from "@/lib/db";
import { examMapFor } from "@/lib/papers";
import { MapView } from "./MapView";

export const dynamic = "force-dynamic";

export const metadata = { title: "Exam map" };

export default async function MapPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  const { rows, papers, unread } = examMapFor(db, id);
  return <MapView setId={id} rows={rows} papers={papers} unread={unread} hasSources={listSources(db, id).length > 0} />;
}
