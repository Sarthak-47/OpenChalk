import { Fragment } from "react";
import type { AheadDay } from "@/lib/today";

const day = (date: string) => new Date(`${date}T00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

/** The next days of the exam plans, with every subject in one table. */
export function WeekAhead({ days }: { days: AheadDay[] }) {
  if (days.length === 0) return null;
  return (
    <section className="ahead">
      <h2>The week ahead</h2>
      <table className="week">
        <tbody>
          {days.map((d) => {
            const parts = [
              ...d.exams.map((s) => <b key={`e${s}`} className="exam">Exam: {s}</b>),
              ...d.mocks.map((s) => <b key={`m${s}`}>Mock paper: {s}</b>),
              // Names while they are few; a count says more than the same long list every day.
              ...(d.study.length > 2 ? [`${d.study.length} ${d.exams.length + d.mocks.length > 0 ? "other " : ""}subjects`] : d.study),
            ];
            return (
              <tr key={d.date}>
                <th scope="row">{day(d.date)}</th>
                <td>{parts.map((p, i) => <Fragment key={i}>{i > 0 && ", "}{p}</Fragment>)}</td>
                <td>{d.minutes} min</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
