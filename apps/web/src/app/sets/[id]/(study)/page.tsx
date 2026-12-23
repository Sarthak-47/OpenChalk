import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHead } from "@/components/PageHead";
import { studentNow } from "@/lib/clock";
import { getDb, getStudySet } from "@/lib/db";
import { peekFor, todayFor } from "@/lib/today";
import { TodayView } from "./TodayView";

export default async function TodayPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  const set = getStudySet(db, id);
  if (!set) notFound();
  const today = todayFor(db, set, await studentNow());
  const topic = today.tasks.find((t) => t.topic)?.topic;
  return (
    <>
      <PageHead title={set.title} sub={set.subject}>
        {today.daysLeft !== null ? (
          <div className="countdown">
            {today.daysLeft === 0 ? "Exam today" : `${today.daysLeft} day${today.daysLeft === 1 ? "" : "s"} left`}
            <small>Exam on {new Date(`${today.examDate}T00:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}</small>
          </div>
        ) : (
          <Link className="btn" href={`/sets/${id}/exam`}>Set your exam date</Link>
        )}
      </PageHead>
      <TodayView today={today} peek={peekFor(db, id, topic)} />
    </>
  );
}
