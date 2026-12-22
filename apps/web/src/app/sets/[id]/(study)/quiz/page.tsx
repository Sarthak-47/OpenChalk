import { getArtifact, getDb, listSources } from "@/lib/db";
import type { QuizQuestion } from "@/lib/generate";
import { QuizView } from "./QuizView";

export default async function QuizPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  const quiz = getArtifact<{ questions: QuizQuestion[] }>(db, id, "quiz");
  return <QuizView setId={id} initial={quiz?.questions ?? []} hasSources={listSources(db, id).length > 0} />;
}
