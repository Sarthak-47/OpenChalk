import { getArtifact, getDb, listSources } from "@/lib/db";
import type { Notes } from "@/lib/generate";
import { NotesView } from "./NotesView";

export const metadata = { title: "Notes" };

export default async function NotesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  return <NotesView setId={id} initial={getArtifact<Notes>(db, id, "notes")} hasSources={listSources(db, id).length > 0} />;
}
