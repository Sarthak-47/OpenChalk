import { getArtifact, getDb, listSources } from "@/lib/db";
import type { QuizQuestion } from "@/lib/generate";
import { QuizView } from "./QuizView";

export const metadata = { title: "Quiz" };

export default async function QuizPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ topic?: string }> }) {
  const { id } = await params;
  const db = getDb();
  const quiz = getArtifact<{ generatedAt: string; questions: QuizQuestion[] }>(db, id, "quiz");
  return <QuizView setId={id} topic={(await searchParams).topic?.slice(0, 200)} initial={quiz?.questions ?? []} hasSources={listSources(db, id).length > 0} />;
}
