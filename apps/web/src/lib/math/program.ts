import { compute, type Computed } from "./engine";
import { parseUnit, readUnits, showQuantity, UndefinedName, UnitCalculator, unitList, type Quantity } from "./units";

/**
 * Runs the calculator lines of a solution. Values with units are worked out by
 * the unit calculator; SymPy gets the same lines in SI numbers, for what that
 * one cannot do (integrals, equations, matrices).
 */

export interface Value {
  latex: string;
  /** In SI. */
  numbers: number[];
  /** The same numbers in the units the student sees. */
  shown: number[];
  /** What each number measures, in SI, when the unit calculator found it. */
  units?: string[];
  text: string;
  quantity?: Quantity;
  /** One piece of LaTeX per value, for an answer with several. */
  items?: string[];
  /** What SymPy found, as text, when the result still has letters in it. */
  formula?: string;
  /** The unit of the result, as shown. */
  unit?: string;
}

export interface Outcome {
  value: Value | null;
  /** Names nothing defined. */
  missing: string[];
  /** Why the line cannot be trusted, in words the model can act on. */
  problem?: string;
}

const HEAT = /°\s*C|\\circ|\bcelsius\b|\bdeg(?:rees?)?\s*C\b|\btemperature|\bheat(?:ed|ing)?\b/i;
const CHEMISTRY = /\bpH\b|\bpK|\bK_?\{?[abw]\b|\bbuffer\b|\btitrat/i;

const LENGTH = "(?:mm|cm|km|m|ft|in)";

/** Other names for what the calculator knows. */
const SAME: [RegExp, string][] = [
  [/(?<![\w.])(?:(?:np|numpy|math|sympy|sp)\.)?arc(sin|cos|tan|tan2)(?=\s*\()/g, "a$1"],
  [/(?<![\w.])(sin|cos|tan)\s*(?:\^|\*\*)\s*(?:\(\s*-\s*1\s*\)|-\s*1)\s*(?=\()/g, "a$1"],
  [/(?<![\w.])(?:Abs|fabs)(?=\s*\()/g, "abs"],
  [/(?<![\w.])ceiling(?=\s*\()/g, "ceil"],
  [/(?<![\w.])(?:math\.)?(?:comb|nCr|nCk|choose)(?=\s*\()/g, "binomial"],
  [/(?<![\w.])(?:np\.|math\.)?(?:radians|deg2rad)\(\s*(\d+(?:\.\d+)?)\s*(?:deg)?\s*\)/g, "($1 * pi / 180)"],
  [/(?<![\w.])(?:np\.|math\.)?(?:PI|Pi)(?![\w(]|\s*=(?!=))/g, "pi"],
];

/**
 * What a model writes and what it means are not always the same line:
 * "[a, b] = solve(…)", "6 m ^ 2" for the square of 6 m, "2*pi*300/60 rad/s",
 * and "/ 10^6" to turn N mm into kN m, which the units do by themselves.
 */
export function asMeant(line: string, problem: string): string {
  let s = SAME.reduce((text, [from, to]) => text.replace(from, to), line).replace(/^\s*[[(]\s*([A-Za-z]\w*(?:\s*,\s*[A-Za-z]\w*)+)\s*[\])]\s*=(?!=)/, "$1 =");
  s = s.replace(new RegExp(`(?<![\\w.])(\\d+(?:\\.\\d+)?)\\s*(${LENGTH})\\s*\\^\\s*([234])(?![\\w.])`, "g"), (all, n: string, unit: string, power: string) => {
    const at = (after: string) => new RegExp(`(?<![\\w.])${n.replace(".", "\\.")}\\s*(?:\\\\,|\\\\text\\{|\\\\mathrm\\{)?\\s*${unit}${after}`).test(problem);
    // The problem has 6 m, and nowhere 6 m^2.
    return at("(?![\\w^²³⁴])") && !at("\\}?\\s*(?:\\^|[²³⁴2-4])") && !new RegExp(`(?:square|sq\\.?|cubic|cu\\.?)\\s*${unit}`, "i").test(problem) ? `(${n} ${unit})^${power}` : all;
  });
  // Numbers up to the end, then one rate: the unit belongs to all of them.
  s = s.replace(/^(\s*(?:[A-Za-z]\w*\s*=\s*)?)((?:[\d.\s*/()]|\bpi\b)*\/\s*\d[\d.]*)\s+((?:rad|rev|km|cm|mm|m)\s*\/\s*(?:s|min|hr?))\s*$/, "$1($2) $3");
  const tail = /^(.*[\w)\]])\s*\/\s*(1000|1000000|1e3|1e6|10\s*(?:\^|\*\*)\s*\(?\s*[36]\s*\)?)\s*$/.exec(s);
  if (tail && !/\d\s*$/.test(tail[1]) && /\d\s*(?:mm|cm|m|N|kN|Pa|kPa|MPa|GPa|W|kW|J|kJ|V|A|g|kg)\b/.test(tail[1]) && !/(?<![\d.])10{3}(?:000)?(?![\d.])/.test(problem.replace(/(\d),(?=\d{3})/g, "$1"))) s = tail[1];
  return s;
}

/** What the letters of a line mean depends on the problem: C is a temperature in one and a charge in another. */
export function dialect(problem: string): (line: string) => string {
  const heat = HEAT.test(problem) && !/coulomb/i.test(problem);
  const acid = CHEMISTRY.test(problem);
  const comma = /\d,\d{1,2}(?!\d)/.test(problem) && !/\d\.\d/.test(problem);
  return (line) => {
    let s = asMeant(line, problem).replace(/(\d),(\d{3})(?=\s*[A-Za-z])/g, "$1$2");
    if (heat) s = s.replace(/(\d\s*[A-Za-z]+\s*\/\s*\(?\s*(?:kg|g|mol|m\s*\^?\s*[23]|m)\s*[*·]?\s*)(?:°\s*|deg)?C\b/g, "$1K").replace(/(\d)\s*C\b(?!\s*\()/g, "$1 degC");
    // "25 + 273.15" is a temperature in kelvin, whether or not it says so.
    if (heat) s = s.replace(/(?<![\w.])(-?\d+(?:\.\d+)?)\s*(?:degC|K)?\s*\+\s*273(?:\.1[56]?)?(?![\d.])(?:\s*K\b)?/g, "$1 degC");
    // pH and Ka tables take concentrations in mol/L as plain numbers.
    if (acid) s = s.replace(/(\d)\s*(?:M|mol\s*\/\s*L|mol\s+L\^-1)\b/g, "$1");
    // "0,25" where the problem writes decimals that way.
    if (comma) s = s.replace(/^(\s*(?:[A-Za-z]\w*\s*=\s*)?\d+),(\d+)(\s*[A-Za-z].*)?$/, "$1.$2$3");
    return s;
  };
}

/** Units as maths. A plain \text{} cannot hold the ^ of m^2. */
export function quantityLatex(text: string): string {
  const m = /^(-?[\d.]+)(?:e([-+]?\d+))?(\s*)([\s\S]*)$/.exec(text);
  if (!m) return `\\text{${text}}`;
  const number = m[2] ? `${m[1]} \\times 10^{${Number(m[2])}}` : m[1];
  if (!m[4]) return number;
  if (m[4] === "°") return `${number}^\\circ`;
  const unit = m[4].replace(/%/g, "\\%").replace(/°C/g, "^\\circ{C}").replace(/\s*\/\s*/g, "/").replace(/·|\s+/g, "\\cdot ").replace(/Ω/g, "\\Omega ").replace(/µ/g, "\\mu ").replace(/\^(?:\((-?\d+(?:\.\d+)?)\)|(-?\d+(?:\.\d+)?))/g, (_, a?: string, b?: string) => ((a ?? b)!.length > 1 ? `^{${a ?? b}}` : `^${a ?? b}`));
  return `${number}${m[4] === "%" ? "" : "\\ "}\\mathrm{${unit}}`;
}

/** The factor or bracket that ends just here: "delta_h", "sqrt(k / m)", "250 mL", "d^2". */
function lastFactor(text: string): string | null {
  const power = /\s*\^\s*(?:\(\s*-?[\d./]+\s*\)|-?\d+(?:\.\d+)?)\s*$/.exec(text)?.[0] ?? "";
  const body = text.slice(0, text.length - power.length).trimEnd();
  if (body.endsWith(")")) {
    let depth = 0;
    for (let i = body.length - 1; i >= 0; i--) {
      if (body[i] === ")") depth++;
      if (body[i] === "(" && --depth === 0) return (/[A-Za-z]\w*$/.exec(body.slice(0, i))?.[0] ?? "") + body.slice(i) + power;
    }
    return null;
  }
  const m = /(?:(?<![\w.])\d[\d.]*\s*[A-Za-z]+(?:\/[A-Za-z]+)?|(?<![\w.])[A-Za-z]\w*)$/.exec(body);
  return m && m[0] + power;
}

/**
 * "k_Nm = k * 1000" for a k of 12 N/mm, "sqrt(2 * dh * 1000)" for a dh in kJ/kg: the unit has been
 * converted already, and doing it again makes the result a thousand times too large. Not when 1000
 * is a value of the problem, or may be a density.
 */
export function convertedOnce(line: string, value: (expr: string) => Quantity | undefined, problem: string): string {
  const given = new Set((problem.replace(/(\d),(?=\d{3})/g, "$1").match(/\d+(?:\.\d+)?(?:e[-+]?\d+)?/g) ?? []).map(Number));
  const start = /^\s*[A-Za-z]\w*\s*=(?!=)/.exec(line)?.[0].length ?? 0;
  const by = /(?<!\*)\s*([*/])\s*(3600|0\.001|1000000|1000|1e[-+]?0?[369]|\(\s*10\s*(?:\^|\*\*)\s*\(?\s*-?\s*[369]\s*\)?\s*\)|10\s*(?:\^|\*\*)\s*(?:\(\s*-?\s*[369]\s*\)|-?[369]))(?=\s*(?:$|[)*/+\-,\]]))(?!\s*\*\*)/g;
  let out = line;
  for (const m of [...line.matchAll(by)].reverse()) {
    if (m.index < start) continue;
    const power = /10\s*(?:\^|\*\*)\s*\(?\s*(-?)\s*(\d)/.exec(m[2]);
    const factor = power ? 10 ** Number(power[1] + power[2]) : Number(m[2]);
    const before = lastFactor(line.slice(start, m.index));
    if (!before || given.has(factor)) continue;
    const size = m[1] === "/" ? 1 / factor : factor;
    // "12 V / 1000" may be ohms without their name. Only a prefix that says the same is a repetition.
    const literal = /^\d[\d.]*\s*([A-Za-z]+)(?:\/([A-Za-z]+))?/.exec(before);
    const prefix = literal && (/^k[A-Za-z]/.test(literal[1]) || /^mm$/.test(literal[2] ?? "") ? 1e3 : /^M[A-Z]/.test(literal[1]) ? 1e6 : /^(?:m[A-Za-z]|g$)/.test(literal[1]) ? 1e-3 : 0);
    if (literal && Math.abs(size / (prefix || NaN) - 1) > 1e-9) continue;
    if (literal && !prefix) continue;
    const unit = value(before)?.unit;
    if (!unit) continue;
    if (size === 1000 && (/^m\^3/.test(unit) || /\b(?:water|fluid|liquid|oil|density|pump\w*|flow\w*)\b/i.test(problem))) continue;
    out = out.slice(0, m.index) + out.slice(m.index + m[0].length);
  }
  return out;
}

function valueOf(quantities: Quantity[], unit: string | undefined): Value {
  const units = unitList(unit, quantities.length);
  const texts = quantities.map((q, i) => showQuantity(q, units[i]));
  const items = texts.map(quantityLatex);
  return {
    latex: items.join(",\\; "),
    items: items.length > 1 ? items : undefined,
    numbers: quantities.map((q) => q.value),
    units: quantities.map((q) => q.unit),
    shown: texts.map((t) => Number(/^-?[\d.]+(?:e[-+]?\d+)?/i.exec(t)?.[0] ?? NaN)),
    text: texts.join(", "),
    quantity: quantities.length === 1 ? quantities[0] : undefined,
    unit: quantities.length === 1 ? texts[0].replace(/^-?[\d.]+(?:e[-+]?\d+)?\s*/i, "") || undefined : undefined,
  };
}

/** 49 K between two streams is no temperature of -224 °C: a difference is shown in kelvin. */
export function asDifference(line: string, unit: string | undefined, found: Quantity[], problem: string): string | undefined {
  const units = unitList(unit, found.length);
  if (!units.some((u) => parseUnit(u)?.celsius)) return unit;
  const [, left = "", right] = /^\s*(?:([A-Za-z]\w*)\s*=(?!=))?\s*([\s\S]*)$/.exec(line)!;
  const names = found.length > 1 ? right.trim().replace(/^\[(.*)\]$/, "$1").split(",") : [left || right];
  const cold = /[-−]\s*1[2-9]\d|[-−]\s*2\d\d|cryo|liquid (?:nitrogen|oxygen|helium|hydrogen)/i.test(problem);
  return found.map((q, i) => {
    const u = units[i] ?? "";
    const gap = /^\s*(?:d|delta|del)_?(?:T|t|theta)|lmtd|_lm(?:_|$)|T_?lm|diff|rise|drop/i.test(names[i] ?? "") || (q.value < 150 && !cold);
    return q.unit === "K" && gap && parseUnit(u)?.celsius ? "K" : u;
  }).join(", ");
}

/** Bits are counted: "B * log2(1 + SNR)" comes out in 1/s and means bits/s. */
const counts = (want: string, got: string) => (want === "bits" && got === "") || (want === "bits / s" && got === "s^-1");

const MIXED = /do not match|Unexpected type|plain number/;

export class Program {
  private calc = new UnitCalculator();
  private at = 0;

  private constructor(
    private lines: string[],
    private si: string[],
    private exact: Computed[] | null,
    /** This problem has units. */
    readonly unitful: boolean,
    private problem: string,
  ) {}

  /**
   * All lines at once: the engine answers them in one go. `asked` lists every unit the solution mentions,
   * `open` the letters that stand for something the problem does not give: an area A is no ampere.
   */
  static async start(written: string[], problem: string, asked: (string | undefined)[], open: string[] = []): Promise<Program> {
    const names = new Set([...open, ...written.flatMap((l) => /^\s*([A-Za-z]\w*)\s*=(?!=)/.exec(l)?.[1] ?? [])]);
    const has = (n: string) => names.has(n);
    // "2 m" in a sum over m is no metre: the problem or an answer has to have units too.
    const unitful = written.some((l) => safely(() => readUnits(l, has).hasUnits)) && (asked.some((u) => parseUnit(u)) || Boolean(safely(() => readUnits(problem).hasUnits)));
    const trial = new UnitCalculator(open);
    const lines = unitful
      ? written.map((l) => {
          safely(() => trial.si(l));
          const once = convertedOnce(l, (expr) => safely(() => trial.run(expr))?.quantity, problem);
          safely(() => trial.run(once));
          return once;
        })
      : written;
    const first = new UnitCalculator(open);
    const si = unitful ? lines.map((l) => safely(() => first.si(l)) ?? l) : lines;
    const program = new Program(lines, si, lines.length ? await compute(si) : null, unitful, problem);
    program.calc = new UnitCalculator(open);
    if (unitful) lines.forEach((l) => safely(() => program.calc.si(l)));
    return program;
  }

  /** The next line. `unit` is what its result should be shown in. */
  next(written: string, unit: string | undefined, undefinedIn: (line: string) => string[]): Outcome {
    const at = this.at++;
    const line = this.lines[at] ?? written;
    const plain = this.si[at] ?? line;
    const sym = this.exact?.[at] ?? null;
    let why: unknown;
    let found: Quantity[] | null = null;
    try {
      const r = this.calc.run(line, unit);
      found = r.list ?? [r.quantity!];
    } catch (e) {
      why = e;
    }
    if (found && this.unitful) {
      unit = asDifference(line, unit, found, this.problem);
      const units = unitList(unit, found.length);
      found = found.map((q, i) => {
        const want = parseUnit(units[i])?.unit ?? "";
        // A plain number asked for in bytes counts bytes: 6e9 records of 500 is no number of bits.
        const each = q.unit === "" && /byte|B$/.test(units[i] ?? "") && !/\*\s*8(?![\d.])/.test(line) ? 8 : 1;
        return counts(want, q.unit) ? { ...q, value: q.value * each, unit: want } : q;
      });
      const value = valueOf(found, unit);
      const wrong = found.findIndex((q, i) => {
        const want = parseUnit(units[i]);
        return want !== null && want.unit !== q.unit;
      });
      const problem =
        wrong < 0
          ? undefined
          : `"${line}" comes out ${found[wrong].unit ? `in ${showQuantity(found[wrong]).replace(/^\S+\s/, "")}` : "without a unit"}, not in ${units[wrong]}. Either the formula is wrong or a number is missing its unit. Write units inside every number`;
      return { value, missing: [], problem };
    }
    const missing = undefinedIn(plain);
    if (missing.length) return { value: null, missing };
    if (this.unitful && why instanceof UndefinedName && !sym?.ok) return { value: null, missing: why.names };
    if (sym?.ok) return this.exactly(line, sym, unit, why);
    if (found) return { value: valueOf(found, unit), missing: [] };
    return { value: null, missing: [], problem: `the calculator could not run "${line}"${sym && !sym.ok ? `: ${sym.error}` : why ? `: ${(why as Error).message}` : ""}` };
  }

  private exactly(line: string, sym: Extract<Computed, { ok: true }>, unit: string | undefined, why: unknown): Outcome {
    const letters = /[A-Za-z]/.test(sym.text.replace(/\d(?:\.\d+)?e[-+]?\d+/g, ""));
    const formula = letters ? sym.text : undefined;
    const units = unitList(unit, sym.numbers.length).map((u) => parseUnit(u));
    if (!sym.numbers.length || letters || !units.length || units.some((u) => !u)) {
      if (this.unitful && !letters && sym.numbers.length === 1) this.remember(line, { value: sym.numbers[0], unit: "" });
      const value: Value = { latex: sym.latex, text: sym.text, numbers: sym.numbers, shown: sym.numbers, formula, quantity: sym.numbers.length === 1 && !letters ? { value: sym.numbers[0], unit: "" } : undefined };
      return { value, missing: [], problem: this.mixed(line, why) };
    }
    // Lines in SI give SI numbers. Without any units in the lines, the number already is in the unit asked for.
    const quantities = sym.numbers.map((n, i): Quantity => {
      const u = units[i]!;
      if (u.label === "%") return { value: Math.abs(n) > 1.5 ? n / 100 : n, unit: "" };
      return { value: this.unitful ? n : n * u.factor + (u.celsius ? 273.15 : 0), unit: u.unit };
    });
    if (quantities.length === 1) this.remember(line, quantities[0]);
    return { value: valueOf(quantities, this.unitful ? asDifference(line, unit, quantities, this.problem) : unit), missing: [], problem: this.mixed(line, why) };
  }

  private mixed(line: string, why: unknown): string | undefined {
    if (!this.unitful || !why || /\b(?:max|min)\(/.test(line) || !MIXED.test((why as Error).message)) return undefined;
    return `"${line}" mixes numbers with and without units, or different kinds of units. Write the unit inside every number, e.g. "(30 m/s)^2"`;
  }

  private remember(line: string, q: Quantity) {
    const name = /^\s*([A-Za-z]\w*)\s*=(?!=)/.exec(line)?.[1];
    if (name && this.unitful) this.calc.set(name, q);
  }
}

function safely<T>(f: () => T): T | undefined {
  try {
    return f();
  } catch {
    return undefined;
  }
}
