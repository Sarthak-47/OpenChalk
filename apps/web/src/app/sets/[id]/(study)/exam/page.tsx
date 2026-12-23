import { listCards } from "@/lib/cards";
import { studentNow } from "@/lib/clock";
import { getArtifact, getDb, listSources } from "@/lib/db";
import { daysUntil } from "@/lib/exam";
import type { MockPaper } from "@/lib/generate";
import { planFor } from "@/lib/today";
import { ExamView } from "./ExamView";

export const dynamic = "force-dynamic";

export const metadata = { title: "Exam prep" };

export default async function ExamPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  const today = await studentNow();
  const { info, plan, triage } = planFor(db, id, today);
  return (
    <ExamView
      setId={id}
      info={info}
      daysLeft={info ? daysUntil(info.date, today) : null}
      plan={plan}
      triage={triage}
      mock={getArtifact<MockPaper>(db, id, "mock")}
      hasSources={listSources(db, id).length > 0}
      hasCards={listCards(db, id, "active").length > 0}
    />
  );
}
