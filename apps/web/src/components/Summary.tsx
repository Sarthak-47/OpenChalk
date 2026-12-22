"use client";

import { Md } from "./Md";
import type { SessionSummary } from "@/lib/tutor/session";

export function SummaryCard({ s, onClose }: { s: SessionSummary; onClose: () => void }) {
  return (
    <section className="paper stack">
      <h2>What we covered</h2>
      <Md text={s.summary} />
      {s.struggled.length > 0 && (
        <div>
          <h3>Worth reviewing</h3>
          <ul>{s.struggled.map((x, i) => <li key={i}><Md text={x.concept} inline /></li>)}</ul>
        </div>
      )}
      <p>
        {s.cardsAdded > 0 ? `${s.cardsAdded} review card${s.cardsAdded === 1 ? "" : "s"} added to your deck. ` : ""}Next time: <Md text={s.next} inline />
      </p>
      <button className="primary" onClick={onClose}>Close</button>
    </section>
  );
}
