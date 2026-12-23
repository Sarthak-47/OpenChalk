import { compute } from "../math/engine";
import { checkEquation, evaluateQuantity, numbersIn } from "../math/verify";
import type { BoardEvent } from "../whiteboard/events";
import { speakable } from "./speakable";

/**
 * One live turn, line by line, between the model and the student: ids are
 * made unique across the lesson, speech is made speakable, and written
 * arithmetic is run through the calculator before it reaches the board.
 */

type Draw = Extract<BoardEvent, { t: "draw" }>;

/** Ids like "d1" come back every turn. Give each turn its own. */
export class TurnIds {
  private mine = new Map<string, string>();
  constructor(
    private turn: number,
    private board: Set<string>,
  ) {}

  private fresh(id: string): string {
    let name = `t${this.turn}-${id.replace(/^t\d+-/, "")}`;
    const taken = new Set(this.mine.values());
    for (let n = 2; taken.has(name) || this.board.has(name); n++) name = `t${this.turn}-${id.replace(/^t\d+-/, "")}.${n}`;
    this.mine.set(id, name);
    return name;
  }

  /** This turn's item first, then one from earlier that is still on the board. */
  private find(id: string): string | null {
    return this.mine.get(id) ?? (this.board.has(id) ? id : null);
  }

  apply(e: BoardEvent): BoardEvent | null {
    if (e.t === "say") return { ...e, id: this.fresh(e.id) };
    if (e.t !== "draw" && e.t !== "annotate") return e;
    // A sentence that does not exist: draw it with the next thing said.
    const say = e.at ? this.mine.get(e.at.say) : undefined;
    const at = e.at && say ? { ...e.at, say } : undefined;
    if (e.t === "annotate") {
      const target = this.find(e.target);
      return target ? { ...e, target, at } : null;
    }
    if (e.shape === "arrow") {
      const [from, to] = [this.find(e.from), this.find(e.to)];
      return from && to ? { ...e, from, to, at, id: this.fresh(e.id) } : null;
    }
    return { ...e, at, id: this.fresh(e.id) };
  }
}

const latexOf = (e: Draw): string | undefined => (e.shape === "math" || e.shape === "answer" || e.shape === "step" ? e.latex : undefined);
const tidy = (n: number) => String(Number(n.toPrecision(Math.abs(n) >= 1 ? 5 : 4)));

/** Put the right value where the last number of a line is. */
export function withResult(latex: string, value: string): string {
  const at = latex.search(/-?\d+(?:\.\d+)?(?![\s\S]*\d)/);
  const eq = latex.lastIndexOf("=");
  const approx = latex.lastIndexOf("\\approx");
  if (at < 0 || at < Math.max(eq, approx)) return `${latex.replace(/[\s=]+$/, "")} = ${value}`;
  return latex.slice(0, at) + latex.slice(at).replace(/^-?\d+(?:\.\d+)?/, value);
}

/**
 * After a wrong answer the student tries again, so a line that states the
 * expected value is held back. Small models let it slip however they are told.
 */
export function givesAway(line: string, expected: string | undefined, asked = ""): boolean {
  const want = numbersIn(expected ?? "");
  if (want.length !== 1) return false;
  const same = (n: number) => Math.abs(n - want[0]) <= Math.max(1e-9, 0.005 * Math.abs(want[0]));
  const all = (t: string) => [...t.replace(/\\(?:text|mathrm)\{([^{}]*)\}/g, " $1").matchAll(/(?<![\d.])-?\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
  return !all(asked).some(same) && all(line).some(same);
}

export interface Checked {
  event: Draw;
  /** What the calculator says, when the line was wrong. */
  fix?: string;
}

/** Run the line's calculator input, or its own arithmetic, and correct it if needed. */
export async function checkWritten(e: Draw, before: string[], run = compute): Promise<Checked> {
  if (e.shape === "matrix") {
    // The whole matrix comes from the calculator when it says how it is worked out.
    const calc = e.calc?.trim();
    const r = calc && calc.length < 1500 ? (await run([...before, calc]))?.at(-1) : undefined;
    const cols = e.rows[0]?.length ?? 0;
    const event = { ...e, calc: undefined };
    if (!r?.ok || r.numbers.length !== cols * e.rows.length) return { event };
    const rows = e.rows.map((cells, i) => cells.map((_, j) => tidy(r.numbers[i * cols + j])));
    const same = e.rows.flat().every((c, i) => Math.abs(Number(c) - r.numbers[i]) <= Math.max(0.02 * Math.abs(r.numbers[i]), 0.0051));
    return same ? { event } : { event: { ...event, rows } as Draw, fix: `The matrix ${e.name ?? ""} was wrong: the calculator gives ${r.text}. The board now shows that.` };
  }
  const latex = latexOf(e);
  if (!latex) return { event: e };
  const calc = "calc" in e ? e.calc?.trim() : undefined;
  const clean = { ...e, calc: undefined } as Draw;
  const wrong = (value: string, asLatex: string): Checked => ({
    event: { ...clean, latex: asLatex } as Draw,
    fix: `The line "${latex}" was wrong: the calculator gives ${value}. The board now shows ${value}.`,
  });
  if (calc && calc.length < 1500) {
    let got: { numbers: number[]; latex: string; text: string } | null = null;
    try {
      const q = evaluateQuantity(calc);
      if (!q.unit) got = { numbers: [q.value], latex: tidy(q.value), text: tidy(q.value) };
    } catch {
      const r = (await run([...before, calc]))?.at(-1);
      if (r?.ok) got = r;
    }
    if (got?.numbers.length) {
      // "3 mA" for 0.003 is the same answer in another unit.
      const said = numbersIn(latex.replace(/\\(?:text|mathrm)\{[^{}]*\}/g, " ")).concat([...latex.matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => Number(m[0])));
      const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.02 * Math.abs(b), 0.0051);
      const scaled = (v: number) => said.some((x) => near(x, v) || [1e3, 1e6, 1e9, 1e-3, 1e-6, 100].some((k) => v !== 0 && Math.abs(x / (v * k) - 1) < 0.02));
      if (got.numbers.every(scaled)) return { event: clean };
      // Several values cannot be patched into the line, so write them out.
      return got.numbers.length === 1 ? wrong(tidy(got.numbers[0]), withResult(latex, tidy(got.numbers[0]))) : wrong(got.text, `${latex.split("=")[0].trim()} = ${got.latex}`);
    }
  }
  const eq = checkEquation(latex);
  if (eq && !eq.ok) {
    const value = /is (-?[\d.e+-]+), not/.exec(eq.reason ?? "")?.[1];
    if (value) return wrong(value, withResult(latex, value));
  }
  return { event: clean };
}

/** Speech the student should hear: words, not notation or leftovers of the format. */
export function spoken(text: string): string {
  return speakable(text.replace(/\[board:[^\]]*\]?/g, " ").replace(/\{"t"[\s\S]*$/, " "));
}
