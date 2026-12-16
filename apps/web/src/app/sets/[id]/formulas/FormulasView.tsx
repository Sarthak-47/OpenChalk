"use client";

import { useState } from "react";
import { Cite } from "@/components/Cite";
import { useGenerate } from "@/components/Generate";
import { Md } from "@/components/Md";
import type { Formula } from "@/lib/generate";

export function FormulasView({ setId, initial, hasSources }: { setId: string; initial: Formula[]; hasSources: boolean }) {
  const [formulas, setFormulas] = useState(initial);
  const [filter, setFilter] = useState("");
  const gen = useGenerate<Formula[]>(setId);
  const shown = formulas.filter((f) => !filter || `${f.name} ${f.latex} ${f.conditions}`.toLowerCase().includes(filter.toLowerCase()));

  return (
    <div className="stack">
      <div className="row">
        <button className="primary" disabled={gen.busy || !hasSources} onClick={async () => { const f = await gen.run({ kind: "formulas" }); if (f) setFormulas(f); }}>
          {formulas.length ? "Rebuild formula sheet" : "Build formula sheet"}
        </button>
        {formulas.length > 0 && (
          <>
            <input placeholder="Filter formulas" value={filter} onChange={(e) => setFilter(e.target.value)} style={{ maxWidth: 260 }} />
            <button onClick={() => window.print()}>Print</button>
          </>
        )}
      </div>
      {gen.status}
      {!hasSources && <div className="empty">Add material on the Sources tab first.</div>}
      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(340px, 1fr))" }}>
        {shown.map((f, i) => (
          <div key={i} className="card stack">
            <div className="row between"><strong>{f.name}</strong><Cite c={f.citation} /></div>
            <Md text={`$$${f.latex}$$`} />
            {f.variables.length > 0 && (
              <table className="given-table small">
                <tbody>
                  {f.variables.map((v, j) => (
                    <tr key={j}>
                      <td style={{ width: 70 }}><Md text={`$${v.symbol}$`} inline /></td>
                      <td>{v.meaning}</td>
                      <td className="muted" style={{ width: 80 }}>{v.unit}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {f.conditions && <p className="small muted">Applies when: {f.conditions}</p>}
          </div>
        ))}
      </div>
    </div>
  );
}
