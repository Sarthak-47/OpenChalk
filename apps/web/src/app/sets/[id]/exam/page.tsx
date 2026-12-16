import { listCards } from "@/lib/cards";
import { getArtifact, getDb, listSources } from "@/lib/db";
import { buildPlan, daysUntil, duePerDay, MAX_PLAN_DAYS, topicStats, type ExamInfo } from "@/lib/exam";
import type { MockPaper } from "@/lib/generate";
import { ExamView } from "./ExamView";

export const dynamic = "force-dynamic";

export default async function ExamPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  const info = getArtifact<ExamInfo>(db, id, "exam");
  const cards = listCards(db, id, "active");
  const today = new Date();
  const plan = info
    ? buildPlan(info, {
        today,
        duePerDay: duePerDay(cards.filter((c) => c.mastery !== "unfamiliar"), today, MAX_PLAN_DAYS),
        newCards: cards.filter((c) => c.mastery === "unfamiliar").length,
        topics: topicStats(cards),
        hasFormulas: Boolean(getArtifact(db, id, "formulas")),
      })
    : [];
  return (
    <ExamView
      setId={id}
      info={info}
      daysLeft={info ? daysUntil(info.date, today) : null}
      plan={plan}
      mock={getArtifact<MockPaper>(db, id, "mock")}
      hasSources={listSources(db, id).length > 0}
      hasCards={cards.length > 0}
    />
  );
}
