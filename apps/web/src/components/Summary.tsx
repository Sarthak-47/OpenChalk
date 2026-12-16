"use client";

import { Md } from "./Md";
import type { SessionSummary } from "@/lib/tutor/session";

export function SummaryCard({ s, onClose }: { s: SessionSummary; onClose: () => void }) {
  return (
    <div className="card stack">
      <div className="row between"><h3>Session summary</h3><button className="ghost" onClick={onClose}>Close</button></div>
      <Md text={s.summary} />
      {s.struggled.length > 0 && (
        <>
          <strong className="small">Worth reviewing</strong>
          <ul className="small">{s.struggled.map((x, i) => <li key={i}><Md text={x.concept} inline /></li>)}</ul>
        </>
      )}
      <p className="small muted">
        {s.cardsAdded > 0 ? `${s.cardsAdded} review card${s.cardsAdded === 1 ? "" : "s"} added to your deck. ` : ""}Next time: {s.next}
      </p>
    </div>
  );
}
