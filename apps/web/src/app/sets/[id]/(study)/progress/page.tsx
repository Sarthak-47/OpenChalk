import Link from "next/link";
import { PageHead } from "@/components/PageHead";
import { masteryCounts } from "@/lib/cards";
import { calibration, getDb } from "@/lib/db";

const LABELS = ["Guessing", "Unsure", "50/50", "Fairly sure", "Certain"];
const IDEAL = [0.2, 0.4, 0.5, 0.75, 0.95];

export const metadata = { title: "Progress" };

export default async function ProgressPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  const m = masteryCounts(db, id);
  const total = Object.values(m).reduce((a, b) => a + b, 0);
  const cal = calibration(db, id);
  const weekly = db
    .prepare(
      "SELECT strftime('%Y-%W', created_at) AS week, COUNT(*) AS n, AVG(correct) AS acc FROM attempts WHERE study_set_id = ? GROUP BY week ORDER BY week DESC LIMIT 8",
    )
    .all(id) as unknown as { week: string; n: number; acc: number }[];
  const reviews = db
    .prepare("SELECT COUNT(*) AS n FROM reviews r JOIN cards c ON c.id = r.card_id WHERE c.study_set_id = ? AND r.reviewed_at >= datetime('now', '-7 days')")
    .get(id) as unknown as { n: number };

  const overconfident = cal.filter((c) => c.confidence >= 4 && c.n >= 3 && c.accuracy < IDEAL[c.confidence - 1] - 0.2);

  return (
    <>
      <PageHead title="Progress" sub="Compared only with your own past. No leaderboards." />
      <div className="read">
        <p style={{ marginBottom: 18 }}><Link href={`/sets/${id}/mistakes`}>See your mistakes and what they have in common</Link></p>
        <div className="figures">
          <div className="figure"><b>{m.mastered} of {total}</b><span>cards mastered</span></div>
          <div className="figure"><b>{m.familiar}</b><span>familiar, nearly there</span></div>
          <div className="figure"><b>{reviews.n}</b><span>reviews in the last 7 days</span></div>
        </div>

        <section className="section stack">
          <h2>Do you know what you know?</h2>
          <p className="muted">Bars show how often you were right at each level of confidence. The dashed line is where they would be if your confidence were spot on.</p>
          {cal.length === 0 ? (
            <div className="empty"><p>Take a quiz and rate how sure you are before each answer. This chart fills in as you go.</p><Link className="btn" href={`/sets/${id}/quiz`}>Take a quiz</Link></div>
          ) : (
            <>
              <div className="bars plot" aria-hidden="true">
                {LABELS.map((label, i) => {
                  const row = cal.find((c) => c.confidence === i + 1);
                  return (
                    <div key={label} className="col" title={row ? `${label}: ${Math.round(row.accuracy * 100)}% right of ${row.n}` : `${label}: no answers yet`}>
                      <div className="ideal" style={{ bottom: `${IDEAL[i] * 100}%` }} />
                      {row && <div className="bar" style={{ height: `${row.accuracy * 100}%` }} />}
                    </div>
                  );
                })}
              </div>
              <div className="bars labels" style={{ marginTop: 10 }}>
                {LABELS.map((l, i) => {
                  const row = cal.find((c) => c.confidence === i + 1);
                  return <div key={l}><b>{row ? `${Math.round(row.accuracy * 100)}%` : "–"}</b>{l}{row && <><br />{row.n} answer{row.n === 1 ? "" : "s"}</>}</div>;
                })}
              </div>
              {overconfident.length > 0 && (
                <p className="notice warn">When you feel sure, you are right less often than you think. Slow down on “certain” answers and check units and signs.</p>
              )}
            </>
          )}
        </section>

        {weekly.length > 0 && (
          <section className="section">
            <h2>Week by week</h2>
            <table className="table nums">
              <tbody>
                {weekly.map((w) => (
                  <tr key={w.week}>
                    <td>Week {w.week.split("-")[1]}, {w.week.split("-")[0]}</td>
                    <td>{w.n} answer{w.n === 1 ? "" : "s"}</td>
                    <td>{Math.round(w.acc * 100)}% right</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
      </div>
    </>
  );
}
