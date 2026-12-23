import { getDb, listSources, tutorThread } from "@/lib/db";
import { TutorChat } from "./TutorChat";

export const metadata = { title: "Tutor" };

export default async function TutorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  return <TutorChat setId={id} initial={tutorThread(db, id, "main")} hasSources={listSources(db, id).length > 0} />;
}
