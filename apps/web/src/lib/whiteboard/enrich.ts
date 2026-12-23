import { sampleFunction, valueAt } from "../math/verify";
import type { BoardEvent } from "./events";
import type { PlotData } from "./shapes";

/** Plots get their points worked out here, so the browser needs no maths engine. */
export function enrich(e: BoardEvent): BoardEvent & PlotData {
  if (e.t !== "draw" || e.shape !== "plot") return e;
  const fns = e.fns?.length ? e.fns : e.fn ? [{ fn: e.fn, label: e.label }] : [];
  const curves = fns.flatMap((f) => {
    try {
      return [{ pts: sampleFunction(f.fn, e.domain), label: f.label }];
    } catch {
      return [];
    }
  });
  const f = fns[0]?.fn;
  const at = (x: number) => (f ? valueAt(f, x) : null);
  const marks = (e.points ?? []).flatMap((p) => {
    const y = p.y ?? at(p.x);
    return y === null ? [] : [{ x: p.x, y, label: p.label }];
  });
  let tangent: PlotData["tangent"] = null;
  if (e.tangent_at !== undefined) {
    const h = (e.domain[1] - e.domain[0]) / 1e4;
    const [a, y, b] = [at(e.tangent_at - h), at(e.tangent_at), at(e.tangent_at + h)];
    if (a !== null && y !== null && b !== null) tangent = { x: e.tangent_at, y, slope: (b - a) / (2 * h) };
  }
  return { ...e, curves, marks, tangent };
}
