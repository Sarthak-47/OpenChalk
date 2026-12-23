import { getArtifact, getDb, listSources } from "@/lib/db";
import type { TestQuestion } from "@/lib/generate";
import { TestView } from "./TestView";

export const metadata = { title: "Written test" };

export default async function TestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  const t = getArtifact<{ questions: TestQuestion[] }>(db, id, "test");
  return <TestView setId={id} initial={t?.questions ?? []} hasSources={listSources(db, id).length > 0} />;
}
