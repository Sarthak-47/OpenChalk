"use client";

import { useState } from "react";
import { Cite } from "@/components/Cite";
import { useGenerate } from "@/components/Generate";
import { Md } from "@/components/Md";
import { NeedSources, PageHead } from "@/components/PageHead";
import type { Formula } from "@/lib/generate";

export function FormulasView({ setId, initial, hasSources }: { setId: string; initial: Formula[]; hasSources: boolean }) {
  const [formulas, setFormulas] = useState(initial);
  const [filter, setFilter] = useState("");
  const gen = useGenerate<Formula[]>(setId, "formulas");
  const shown = formulas.filter((f) => !filter || `${f.name} ${f.latex} ${f.conditions}`.toLowerCase().includes(filter.toLowerCase()));

  return (
    <>
      <PageHead title="Formula sheet" sub="Every formula in your material, with its units and when it applies.">
        {formulas.length > 0 && <button className="ghost" onClick={() => window.print()}>Print or PDF</button>}
        <button className={formulas.length ? "" : "primary"} disabled={gen.busy || !hasSources} onClick={async () => { const f = await gen.run({ kind: "formulas" }); if (f) setFormulas(f); }}>
          {formulas.length ? "Build it again" : "Build my sheet"}
        </button>
      </PageHead>
      <div className="stack">
        {gen.status}
        {!hasSources && <NeedSources setId={setId} what="The sheet is built" />}
        {formulas.length > 0 && (
          <>
            {formulas.length > 6 && <input className="no-print" placeholder="Find a formula" aria-label="Find a formula" value={filter} onChange={(e) => setFilter(e.target.value)} style={{ maxWidth: 320 }} />}
            <article className="paper">
              {shown.length === 0 && <p>No formula matches “{filter}”.</p>}
              <div className="formula-list">
                {shown.map((f, i) => (
                  <section key={i} className="formula">
                    <h3>{f.name}</h3>
                    <Md text={`$$${f.latex}$$`} />
                    {f.variables.length > 0 && (
                      <table className="table small">
                        <tbody>
                          {f.variables.map((v, j) => (
                            <tr key={j}>
                              <td style={{ width: 64 }}><Md text={`$${v.symbol}$`} inline /></td>
                              <td>{v.meaning}</td>
                              <td className="muted" style={{ width: 76 }}>{v.unit}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                    {f.conditions && <p className="small" style={{ marginTop: 10 }}>Use when: {f.conditions}</p>}
                    <p className="small no-print" style={{ marginTop: 8 }}><Cite c={f.citation} /></p>
                  </section>
                ))}
              </div>
            </article>
          </>
        )}
      </div>
    </>
  );
}
