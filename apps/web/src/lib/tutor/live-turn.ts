import { compute } from "../math/engine";
import { checkEquation, evaluateQuantity, numbersIn, sampleFunction } from "../math/verify";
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

const FORCE_UNIT = /\d\s*(?:k?N(?:\/m)?|kg)\b/;
const MECHANICAL = /\b(?:beams?|supports?|supported|pin|roller|span|moments?|reactions?|truss|block|car|engine|gravity|friction)\b/i;
const SYMBOL = /^\s*(?:[VIRCLEZGS](?:[_\d(= ]|$)|[VIRCLE](?:s|th|eq|in|out|L|S|T|cc|BE|CE|tot|total)\b|[\d.]+\s*(?:[munpkMµμ]?(?:V|A|F|H|W|S|Ω|ohms?)|[kM])\b|[\d.]+\s*[munpkMµμ]?Ω)/;
const ELECTRICAL = /\b(?:batter(?:y|ies)|source|supply|cell|bulb|lamp|LED|diode|motor|switch|resistors?|resistance|capacitors?|inductors?|coil|load|heater|fuse|meter|voltage|current|volts?|amps?|ohms?|parallel|series|internal|ground|sensor)\b/i;
const NEURAL = /\b(?:input|hidden|output|layer|neurons?|features?|bias|weights?|softmax|relu|sigmoid|tanh|embedding|attention|encoder|decoder|class(?:es)?|x|y|h|z)[\d_]*\b/i;

/**
 * Small models draw a beam, or the start of a war, as an electric circuit when
 * it is the first picture that comes to mind. Null when the picture fits;
 * otherwise what to tell the model, or "" to leave the picture out.
 */
const USE_GRAPH = 'The "network" picture is only for neurons, so it was not drawn. Draw things that are joined like this, with your own names: {"t":"draw","id":"g1","shape":"graph","nodes":["T1","Lock A"],"edges":[{"from":"T1","to":"Lock A","label":"holds"}]}.';
export function misfit(e: Draw): string | null {
  if (e.shape === "circuit") {
    const labels = e.elements.map((x) => x.label).filter(Boolean);
    if (labels.some((l) => FORCE_UNIT.test(l) || MECHANICAL.test(l)))
      return 'The "circuit" picture is only for electricity, so it was not drawn. Draw a beam as {"t":"draw","id":"b1","shape":"beam","supports":[{"type":"pin","at":0},{"type":"roller","at":1}],"loads":[{"type":"point","at":0.5,"label":"10 kN"}]} with the real places and loads, and forces on a body as "free_body".';
    return !labels.length || labels.some((l) => SYMBOL.test(l) || ELECTRICAL.test(l)) ? null : "";
  }
  if (e.shape === "network") {
    const labels = e.labels ?? [];
    return labels.length && !labels.some((l) => NEURAL.test(l)) ? USE_GRAPH : null;
  }
  if (e.shape === "plot" && !e.data?.length) {
    const fns = e.fns?.length ? e.fns.map((f) => f.fn) : e.fn ? [e.fn] : [];
    const seen = fns.some((fn) => {
      try {
        return sampleFunction(fn, e.domain, 40).some((p) => p.y !== null);
      } catch {
        return false;
      }
    });
    if (!seen) return `The plot of "${fns.join(", ")}" was empty, because it has letters without a value. Draw it again with numbers for everything except x, such as "9*(1 - exp(-x/2))".`;
  }
  return null;
}

/** A tree with chances on its branches, for a question that has nothing to do with chance: the names stay, the made-up numbers go. */
export function withoutChances(e: Draw, about: string): Draw {
  if (e.shape !== "tree" || /\b(?:probab\w*|chances?|bayes\w*|prior|posterior|likel\w*|random\w*|odds|decision|entropy|expected|test|disease|coins?|dice)\b|%/i.test(about)) return e;
  const edges = e.branches.flatMap((b) => [{ from: e.root, to: b.label }, ...(b.children ?? []).map((c) => ({ from: b.label, to: c.label }))]);
  return { t: "draw", id: e.id, at: e.at, shape: "graph", directed: true, nodes: [e.root], edges: edges.slice(0, 14) };
}

const DEGREES = /(\d+(?:\.\d+)?)\s*(?:°|-?\s*deg(?:ree)?s?\b|\^?\{?\\circ)/i;

/**
 * A block on a slope: small models draw it on flat ground, with the normal
 * force straight up. The slope is taken from what the lesson is about.
 */
export function onSlope(e: Draw, about: string): Draw {
  if (e.shape !== "free_body" || e.slope_deg !== undefined || !/\b(?:inclined?|ramp|(?:on|up|down|along)\s+(?:an?|the)\s+(?:[\w°.-]+\s+){0,3}?(?:slope|hill))\b/i.test(about)) return e;
  const angle = Number(DEGREES.exec(about)?.[1] ?? 30);
  return angle > 0 && angle < 80 ? { ...e, slope_deg: angle } : e;
}

const metres = (n: string, unit: string) => Number(n) * (unit === "cm" ? 0.01 : unit === "mm" ? 0.001 : 1);
const LENGTH = String.raw`(\d+(?:\.\d+)?)[\s-]*(mm|cm|m|met(?:re|er)s?)\b`;

/**
 * A load 2 m along a 6 m beam: small models copy the place from the example
 * they were shown. With one point load, where it goes is in the words.
 */
export function loadInPlace(e: Draw, about: string): Draw {
  if (e.shape !== "beam" || e.loads?.filter((l) => l.type === "point").length !== 1) return e;
  const span = new RegExp(String.raw`${LENGTH}(?:[\s-]+(?:long|span))?[\s-]+(?:[a-z-]+\s+){0,3}?beam|beam[^.;]{0,30}?(?:span|length|long)[^.;\d]{0,12}${LENGTH}`, "i").exec(about);
  const place = new RegExp(String.raw`${LENGTH}\s+(?:away\s+)?from\s+(?:the\s+|its\s+)?(left|right)`, "i").exec(about);
  if (!span || !place) return e;
  const share = metres(place[1], place[2]) / metres(span[1] ?? span[3], span[2] ?? span[4]);
  if (!(share >= 0 && share <= 1)) return e;
  const at = place[3].toLowerCase() === "left" ? share : 1 - share;
  return { ...e, loads: e.loads.map((l) => (l.type === "point" ? { ...l, at } : l)) };
}

/** Words in a maths line would run together in italics, and "times" would be a variable. */
function words(latex: string): string {
  const t = latex.replace(/(?<=[\d)}]\s*)\btimes\b(?=\s*[\d({\\])/g, "\\times");
  return !/[\\=^_<>+]/.test(t) && /[A-Za-z]{3,}\s+[A-Za-z]{2,}/.test(t) ? `\\text{${t.replace(/[%#&$]/g, "\\$&")}}` : t;
}

const NAMES = /^(?:[KP]E|Re|Nu|Pr|Gr|Ra|Bi|R?MSE|MAE|SS[ERT]|S[ED]|NTU|COP|LMTD|emf|p[HK]|Var|Cov|Corr|E|P|Pr|det|rank|tr|Loss|Error|[TF][PN])$/i;
/** One quantity with a name, such as R_B, \hat{y}, f(2) or \frac{dL}{dw}: not a sum or a product of them. */
function isName(part: string): boolean {
  const s = part
    .replace(/\\frac\s*\{\s*(?:d|\\partial)[^{}]*\}\s*\{\s*(?:d|\\partial)[^{}]*\}/g, "x")
    .replace(/\\(?:text|mathrm|mathbf|operatorname|vec|hat|bar|tilde|dot|ddot|boldsymbol|overline)\s*\{([^{}]*)\}/g, (_, w) => (w.trim().length > 2 ? "x" : w))
    .replace(/_\{[^{}]*\}|_\\?\w+|\^\{?(?:T|\*|\\top|\\prime|-1|\(\d+\))\}?|'/g, "")
    .replace(/\\left|\\right|\\[,;:! ]/g, "")
    .replace(/(?<=[A-Za-z}])\s*(?:\([^()]*\)|\[[^[\]]*\])\s*$/, "")
    .replace(/\\(?!sum|int|prod|frac|times|cdot|sqrt|pm)[A-Za-z]+/g, "x")
    .replace(/\s+/g, "");
  return /^[A-Za-z|]$|^\|[A-Za-z]+\|$/.test(s) || NAMES.test(s);
}
const UNIT = String.raw`(?:\\[,;:! ]|~|\s|\\(?:text|mathrm|operatorname)\{[^{}]*\}|\\%|%|\\(?:Omega|mu|degree|circ)|\^\{?(?:\\circ|-?\d)\}?|[/·]|\\cdot)*`;
/** "3 mA" and nothing else. */
const ONLY_NUMBER = new RegExp(String.raw`^${UNIT}(-?\s*\d+(?:\.\d+)?)${UNIT}$`);

/**
 * The line with the calculator's value for its result, or null when the line
 * does not state one: "R_B \times 6 - 12 \times 2 = 0" is an equation, whatever
 * R_B comes to, and none of its numbers may change.
 */
export function withResult(latex: string, value: string): string | null {
  const start = latex.lastIndexOf("\\\\") + 1 ? latex.lastIndexOf("\\\\") + 2 : 0;
  const line = latex.slice(start);
  const parts = line.split(/=|\\approx/);
  const first = parts[0];
  // Named, or plain arithmetic from the start.
  if (!isName(first) && /[A-Za-z]/.test(first.replace(/\\[A-Za-z]+(?:\{[A-Za-z /^0-9]*\})?/g, "").replace(/\\(?:sum|int|prod)/g, "S"))) return null;
  if (/\\(?:sum|int|prod)(?![A-Za-z])/.test(first)) return null;
  const last = parts.at(-1)!;
  const m = parts.length > 1 ? ONLY_NUMBER.exec(last) : null;
  if (m) {
    const at = latex.length - last.length + last.indexOf(m[1]);
    return latex.slice(0, at) + inSameUnit(value, Number(m[1].replace(/\s/g, "")), last) + latex.slice(at + m[1].length);
  }
  // "\tau = R \cdot C" is the formula. Its value belongs in a later line, with a unit.
  const plain = parts.at(-1)!.replace(/\\(?:text|mathrm)\{[^{}]*\}|\\[A-Za-z]+/g, " ");
  if (last.trim() && (/[A-Za-z]/.test(plain) || /\\(?:tau|mu|lambda|sigma|theta|omega|alpha|beta|rho|eta|Omega|text|mathrm)/.test(last))) return null;
  return `${latex.replace(/[\s=]+$/, "")} = ${value}`;
}

/** The calculator says 0.003 where the line is in mA. The wrong number still shows which size was meant. */
function inSameUnit(value: string, said: number, last: string): string {
  const v = Number(value);
  if (!v || !said || !/\{\s*(?:[munpkMGμµ]\\?[A-Za-zΩ]|\\mu)/.test(last)) return value;
  const off = (k: number) => Math.abs(Math.log10(Math.abs(said / (v * k))));
  return tidy(v * [1, 1e3, 1e-3, 1e6, 1e-6, 1e9].reduce((best, k) => (off(k) < off(best) - 1 ? k : best)));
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

/**
 * "49.05*cos(30)" for a line that says 30°: calculators count in radians. The
 * angles of sin, cos and tan become radians, and asin, acos and atan give degrees.
 */
export function inDegrees(calc: string, latex: string): string {
  if (!/\\circ|\\degree|°/.test(latex) || /\bpi\b|\bdeg|\brad/i.test(calc)) return calc;
  let out = "";
  for (let i = 0; i < calc.length; ) {
    const m = /^(a(?:rc)?)?(sin|cos|tan)\s*\(/.exec(calc.slice(i));
    if (!m || /\w/.test(calc[i - 1] ?? "")) {
      out += calc[i++];
      continue;
    }
    let end = i + m[0].length;
    for (let open = 1; end < calc.length && open; end++) open += calc[end] === "(" ? 1 : calc[end] === ")" ? -1 : 0;
    const inside = inDegrees(calc.slice(i + m[0].length, end - 1), latex);
    out += m[1] ? `(180/pi*a${m[2]}(${inside}))` : `${m[2]}((${inside})*pi/180)`;
    i = end;
  }
  return out;
}

export interface Checked {
  event: Draw;
  /** What the calculator says, when the line was wrong. */
  fix?: string;
}

/** What a drawing shows, whatever its id and the word it waits for. */
export function sameDrawing(e: Draw): string {
  return JSON.stringify(e, (k, v) => (k === "id" || k === "at" || k === "calc" || k === "n" || k === "title" ? undefined : typeof v === "string" ? v.replace(/\s+/g, " ").trim() : v));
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
  const written = latexOf(e);
  if (!written) return { event: e };
  const latex = words(written);
  const calc = "calc" in e && e.calc ? inDegrees(e.calc.trim(), latex) : undefined;
  const clean = { ...e, latex, calc: undefined } as Draw;
  const wrong = (value: string, asLatex: string | null): Checked => {
    if (asLatex === null) return { event: clean };
    const event = { ...clean, latex: asLatex } as Draw;
    // The result was only missing.
    if (asLatex.startsWith(latex.replace(/[\s=]+$/, ""))) return { event };
    return { event, fix: `The line "${latex}" was wrong: the calculator gives ${value}. The board now shows ${asLatex}.` };
  };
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
      // "Levels \approx 4" is an estimate from experience: a sum made up for it is no better, and has no right to change it.
      if (/^\s*\\text\{[^{}]*\}\s*\\approx\s*\d{1,3}\s*$/.test(latex)) return { event: clean };
      // Several values cannot be patched into the line, so write them out.
      return got.numbers.length === 1 ? wrong(tidy(got.numbers[0]), withResult(latex, tidy(got.numbers[0]))) : wrong(got.text, isName(latex.split("=")[0]) ? `${latex.split("=")[0].trim()} = ${got.latex}` : null);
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
