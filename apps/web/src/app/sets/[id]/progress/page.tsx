import { masteryCounts } from "@/lib/cards";
import { calibration, getDb } from "@/lib/db";

const LABELS = ["Guessing", "Unsure", "50/50", "Fairly sure", "Certain"];
const IDEAL = [0.2, 0.4, 0.5, 0.75, 0.95];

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
    <div className="stack" style={{ maxWidth: 960 }}>
      <div className="grid">
        <div className="card">
          <h3>Mastery</h3>
          <p className="muted small">Counts only cards you recalled on spaced, delayed reviews.</p>
          <p style={{ fontSize: "1.6rem", margin: 0 }}>{m.mastered} <span className="muted small">of {total} mastered</span></p>
          <p className="small muted">{m.familiar} familiar · {m.learning} learning · {m.unfamiliar} new</p>
        </div>
        <div className="card">
          <h3>This week</h3>
          <p style={{ fontSize: "1.6rem", margin: 0 }}>{reviews.n} <span className="muted small">reviews</span></p>
          <p className="small muted">Compared with your own past only. No leaderboards.</p>
        </div>
      </div>

      <div className="card stack">
        <h3>Confidence vs. results (calibration)</h3>
        <p className="muted small">Bars show how often you were right at each confidence level. The dashed line is where a well-calibrated student would be.</p>
        {cal.length === 0 ? (
          <div className="empty">Take a quiz: you rate your confidence before each answer.</div>
        ) : (
          <>
            <div className="bars">
              {LABELS.map((label, i) => {
                const row = cal.find((c) => c.confidence === i + 1);
                return (
                  <div key={label} style={{ display: "flex", flexDirection: "column", justifyContent: "flex-end", height: "100%", position: "relative" }}>
                    <div className="ideal" style={{ bottom: `${IDEAL[i] * 100}%` }} />
                    <div className="bar" style={{ height: `${(row?.accuracy ?? 0) * 100}%`, opacity: row ? 1 : 0.15 }} title={row ? `${Math.round(row.accuracy * 100)}% right of ${row.n}` : "No answers"} />
                  </div>
                );
              })}
            </div>
            <div className="bars small muted" style={{ height: "auto" }}>
              {LABELS.map((l, i) => {
                const row = cal.find((c) => c.confidence === i + 1);
                return <div key={l} style={{ textAlign: "center" }}>{l}<br />{row ? `${Math.round(row.accuracy * 100)}% (${row.n})` : "—"}</div>;
              })}
            </div>
            {overconfident.length > 0 && (
              <p className="notice warn small">When you feel sure, you&apos;re right less often than you think. Slow down on “certain” answers and check units and signs.</p>
            )}
          </>
        )}
      </div>

      <div className="card stack">
        <h3>Accuracy by week</h3>
        {weekly.length === 0 ? (
          <div className="empty">No answers recorded yet.</div>
        ) : (
          <table className="given-table">
            <tbody>
              {weekly.map((w) => (
                <tr key={w.week}>
                  <td>Week {w.week.split("-")[1]}, {w.week.split("-")[0]}</td>
                  <td>{w.n} answers</td>
                  <td>{Math.round(w.acc * 100)}% right</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
