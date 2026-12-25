import { create, all, type MathJsInstance, type Unit } from "mathjs";

/**
 * Numbers with units. A name such as V, m, A or K can be a unit and a
 * variable in the same line ("V = 12 V; I = 12 V / R"), so units are read
 * here, by where they stand: a unit follows a number. Everything else is a
 * name, and a name nobody defined is an error, never a unit.
 */

const math: MathJsInstance = create(all, { number: "number", precision: 14 });
// Untrusted text is parsed below: take out what could reach outside or change the parser.
const parse = math.parse.bind(math);
const makeUnit = math.unit.bind(math) as (text: string) => Unit;
const isUnit = (math as unknown as { Unit: { isValuelessUnit(name: string): boolean } }).Unit.isValuelessUnit;

math.import(Object.fromEntries(["import", "createUnit", "evaluate", "parse", "simplify", "derivative", "resolve", "compile", "chain"].map((name) => [name, () => { throw new Error(`${name} is disabled`); }])), { override: true });

/** Units mathjs has under another name, or not at all. "" is a plain number. */
const ALIAS: Record<string, [factor: number, unit: string]> = {
  rad: [1, ""],
  radian: [1, ""],
  radians: [1, ""],
  deg: [Math.PI / 180, ""],
  degree: [Math.PI / 180, ""],
  degrees: [Math.PI / 180, ""],
  // Textbooks write omega = 2 pi N / 60 with N in rpm, so N counts as it stands.
  rpm: [1, "Hz"],
  VA: [1, "W"],
  kVA: [1e3, "W"],
  MVA: [1e6, "W"],
  var: [1, "W"],
  VAR: [1, "W"],
  kvar: [1e3, "W"],
  kVAR: [1e3, "W"],
  Nm: [1, "J"],
  kNm: [1e3, "J"],
  Ohm: [1, "ohm"],
  Ohms: [1, "ohm"],
  ohms: [1, "ohm"],
  kOhm: [1e3, "ohm"],
  Mohm: [1e6, "ohm"],
  MOhm: [1e6, "ohm"],
  M: [1e3, "mol/m^3"],
  mM: [1, "mol/m^3"],
  hr: [3600, "s"],
  hrs: [3600, "s"],
  sec: [1, "s"],
  secs: [1, "s"],
  kmph: [1 / 3.6, "m/s"],
  kph: [1 / 3.6, "m/s"],
  kbit: [1e3, "b"],
  Mbit: [1e6, "b"],
  Gbit: [1e9, "b"],
  bps: [1, "b/s"],
  kbps: [1e3, "b/s"],
  Mbps: [1e6, "b/s"],
  Gbps: [1e9, "b/s"],
};

const TEMPERATURE = /^(?:degC|celsius)$/;
const known = (name: string) => Object.hasOwn(ALIAS, name) || TEMPERATURE.test(name) || isUnit(name);

/** Common ways students and models write things. */
export function normalizeExpr(expr: string): string {
  return expr
    .replace(/×|·|⋅/g, "*")
    .replace(/÷/g, "/")
    .replace(/[−–]/g, "-")
    .replace(/\*\*/g, "^")
    .replace(/²/g, "^2")
    .replace(/³/g, "^3")
    // "3 x 10^8" and "10^-3" are one number, so a unit may follow them.
    .replace(/(\d)\s*[xX*]\s*10\s*\^\s*(?:\(\s*([-+]?\d+)\s*\)|([-+]?\d+)(?![\w.]))/g, "$1e$2$3")
    .replace(/(?<![\w.)^]\s*)10\s*\^\s*(?:\(\s*([-+]?\d+)\s*\)|([-+]?\d+)(?![\w.]))/g, "1e$1$2")
    .replace(/[Ω\u2126]/g, "ohm")
    .replace(/[µμ](?=[A-Za-z])/g, "u")
    .replace(/°\s*C\b/g, " degC")
    .replace(/°/g, " deg")
    .trim();
}

type Found = { end: number; factor: number; unit: Unit | null; celsius: boolean };
/** A place that can be read two ways: "20 N/A" with a variable A. */
type Choice = (usual: boolean) => boolean;

/** Read "J/kg K", "W/(m K)", "m/s^2", "kN*m" starting at `at`. */
function unitAt(s: string, at: number, isName: (n: string) => boolean, choose: Choice): Found | null {
  let factor = 1;
  let unit: Unit | null = null;
  let celsius = false;
  let count = 0;
  const one = (from: number): { name: string; power: number; end: number } | null => {
    const m = /^([A-Za-z]+)(?![\w(])(?:\s*\^\s*(?:\(\s*(-?\d+(?:\.\d+)?)\s*\)|(-?\d+(?:\.\d+)?)))?/.exec(s.slice(from));
    // "m2" is how people type square metres.
    const squeezed = m ? null : /^([A-Za-z]+)([23])(?![\w(.])/.exec(s.slice(from));
    if (squeezed && known(squeezed[1]) && !isName(squeezed[0])) return { name: squeezed[1], power: Number(squeezed[2]), end: from + squeezed[0].length };
    return m && known(m[1]) ? { name: m[1], power: Number(m[2] ?? m[3] ?? 1), end: from + m[0].length } : null;
  };
  const take = (u: { name: string; power: number }, sign: 1 | -1) => {
    const p = u.power * sign;
    if (TEMPERATURE.test(u.name)) celsius = true;
    const [f, base] = ALIAS[u.name] ?? [1, TEMPERATURE.test(u.name) ? "K" : u.name];
    factor *= f ** p;
    if (base) {
      const next = math.pow(makeUnit(`1 ${base}`), p) as unknown as Unit;
      unit = unit ? (math.multiply(unit, next) as unknown as Unit) : next;
    }
    count++;
  };
  const first = one(at);
  if (!first) return null;
  take(first, 1);
  let end = first.end;
  let sign: 1 | -1 = 1;
  for (;;) {
    const sep = /^(\s*)([*/]?)(\s*)/.exec(s.slice(end))!;
    const tight = !sep[1] && !sep[3];
    const from = end + sep[0].length;
    if (sep[2] === "/" && s[from] === "(") {
      // W/(m K): only when everything inside is a unit.
      const close = s.indexOf(")", from);
      const inside: { name: string; power: number }[] = [];
      let i = from + 1;
      for (let u = one(i); u; u = one(i)) {
        inside.push(u);
        i = u.end + /^\s*[*]?\s*/.exec(s.slice(u.end))![0].length;
      }
      if (!inside.length || i !== close) break;
      if (inside.some((u) => isName(u.name)) && !choose(tight)) break;
      for (const u of inside) take(u, -1);
      end = close + 1;
      sign = 1;
      continue;
    }
    const next = one(from);
    if (!next) break;
    if (sep[2] === "") {
      if (!sep[1]) break;
      // Side by side: "Pa s", and "J/kg K" means J/(kg K).
      take(next, sign);
    } else {
      if (isName(next.name) && !choose(sep[2] === "/" && tight)) break;
      sign = sep[2] === "/" ? -1 : 1;
      take(next, sign);
    }
    end = next.end;
  }
  return { end, factor, unit, celsius: celsius && count === 1 };
}

const SCALAR = new Set("sqrt cbrt nthRoot exp log log2 log10 ln sin cos tan asin acos atan atan2 sinh cosh tanh sec csc cot abs sign pow max min round floor ceil factorial gamma erf hypot".split(" "));
const CONSTANTS = new Set(["pi", "e"]);

interface Read {
  /** The line with every unit taken out and put aside. */
  code: string;
  units: Unit[];
  /** The same line in plain SI numbers, for SymPy. */
  si: string;
  hasUnits: boolean;
}

/** Take the units out of a line. */
export function readUnits(expr: string, isName: (n: string) => boolean = () => false, choose: Choice = (usual) => usual): Read {
  const s = normalizeExpr(expr).replace(/(\d)\s*%\s*\/\s*100\b/g, "$1/100").replace(/(\d)\s*%/g, "$1/100");
  const units: Unit[] = [];
  let code = "";
  let si = "";
  let at = 0;
  let hasUnits = false;
  const add = (text: string) => {
    code += text;
    si += text;
  };
  while (at < s.length) {
    const rest = s.slice(at);
    const number = /^(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?(?![\w.])/i.exec(rest) ?? /^(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/i.exec(rest);
    const word = /^[A-Za-z_]\w*/.exec(rest);
    if (word) {
      add(word[0]);
      at += word[0].length;
      continue;
    }
    if (!number && rest[0] !== ")") {
      add(rest[0]);
      at++;
      continue;
    }
    const length = number ? number[0].length : 1;
    const gap = /^\s*/.exec(s.slice(at + length))![0].length;
    let from = at + length + gap;
    let found = unitAt(s, from, isName, choose);
    // "25 / s" is 25 per second as long as s is not a variable.
    let per = false;
    if (!found && number && /^\/\s*[A-Za-z]/.test(s.slice(from))) {
      from += /^\/\s*/.exec(s.slice(from))![0].length;
      const name = /^[A-Za-z]+/.exec(s.slice(from))![0];
      found = isName(name) ? null : unitAt(s, from, isName, choose);
      per = found !== null;
    }
    if (!found) {
      add(s.slice(at, at + length));
      at += length;
      continue;
    }
    hasUnits = true;
    const scale = per ? 1 / found.factor : found.factor;
    const value = number ? number[0] : ")";
    if (found.celsius && number && !per) {
      // "-5 degC" is below zero, not minus 278 K.
      const minus = /(^|[(,=*/+-]\s*|\s-\s*)-\s*$/.exec(code);
      if (minus && !/[\w)]\s*-\s*$/.test(code)) {
        code = code.replace(/-\s*$/, "");
        si = si.replace(/-\s*$/, "");
      }
      const kelvin = Number((273.15 + (minus && !/[\w)]\s*-\s*$/.test(`${code}-`) ? -1 : 1) * Number(value)).toPrecision(12));
      units.push(found.unit!);
      code += `(${kelvin} * u__${units.length - 1})`;
      si += `(${kelvin})`;
    } else {
      const unit = found.unit && per ? (math.divide(1, found.unit) as unknown as Unit) : found.unit;
      const f = scale === 1 ? "" : ` * ${scale}`;
      if (unit) units.push(unit);
      const inSi = scale * (unit ? siValue(unit) : 1);
      const u = unit ? ` * u__${units.length - 1}` : "";
      const inNumbers = inSi === 1 ? "" : `*${Number(inSi.toPrecision(15))}`;
      if (number && !/\^\s*[-+]?\s*$/.test(code)) {
        code += `(${value}${f}${u})`;
        si += inNumbers ? `(${value}${inNumbers})` : value;
      } else {
        // "415 V / sqrt(20^2 + 15^2) ohm": the unit belongs to what the bracket holds.
        code = grouped(code + value, f + u);
        si = grouped(si + value, inNumbers);
      }
    }
    at = found.end;
  }
  return { code, units, si, hasUnits };
}

/** "a / sqrt(b)" and " * u" as "a / (sqrt(b) * u)". */
function grouped(text: string, tail: string): string {
  if (!tail || !text.endsWith(")")) return text + tail;
  let depth = 0;
  let i = text.length - 1;
  for (; i >= 0; i--) {
    if (text[i] === ")") depth++;
    if (text[i] === "(" && --depth === 0) break;
  }
  if (i < 0) return text + tail;
  const start = i - /[A-Za-z]*\w*$/.exec(text.slice(0, i))![0].length;
  return `${text.slice(0, start)}(${text.slice(start)}${tail})`;
}

const siValue = (u: Unit) => (u.toSI() as Unit).toNumber();

export interface Quantity {
  /** In SI. */
  value: number;
  /** Unit in SI base form, or "" for a plain number. */
  unit: string;
}

export function toQuantity(result: unknown): Quantity {
  if (typeof result === "number") return { value: result, unit: "" };
  if (result && typeof result === "object" && "toSI" in result) {
    const u = result as Unit & { dimensions?: number[] };
    // Rounding leaves m^1e-16 behind after a square root.
    if (u.dimensions?.every((d) => Math.abs(d) < 1e-9)) return { value: siValue(u), unit: "" };
    const si = u.toSI() as Unit;
    return { value: si.toNumber(), unit: si.formatUnits().replace(/\d+\.\d{6,}/g, (n) => String(Number(Number(n).toFixed(3)))) };
  }
  throw new Error("Not a number");
}

export class UndefinedName extends Error {
  names: string[];
  constructor(names: string[]) {
    super(`${names.join(", ")} ${names.length > 1 ? "are" : "is"} not defined`);
    this.names = names;
  }
}

/** Work out one value. Only plain numbers, units and the functions above: lists and ranges can eat all memory. */
function run(read: Read, scope: Record<string, unknown>): unknown {
  const node = parse(read.code.replace(/\bln\b/g, "log"));
  const missing = new Set<string>();
  node.traverse((n, path) => {
    const name = n.type === "FunctionNode" ? String((n as unknown as { fn: { name?: string } }).fn.name ?? "") : "";
    if (n.type === "FunctionNode" ? !SCALAR.has(name) : !["ConstantNode", "SymbolNode", "OperatorNode", "ParenthesisNode"].includes(n.type)) throw new Error(name ? `${name} is not available` : "Only plain numbers and units");
    if (n.type === "SymbolNode" && path !== "fn") {
      const symbol = (n as unknown as { name: string }).name;
      if (!/^u__\d+$/.test(symbol) && !Object.hasOwn(scope, symbol) && !CONSTANTS.has(symbol)) missing.add(symbol);
    }
  });
  if (missing.size) throw new UndefinedName([...missing]);
  return node.compile().evaluate({ ...scope, ...Object.fromEntries(read.units.map((u, i) => [`u__${i}`, u])) });
}

export function evaluateQuantity(expr: string): Quantity {
  if (expr.length > 400) throw new Error("Expression too long");
  return toQuantity(run(readUnits(expr), {}));
}

/** The unit asked for: "mA", "kN·m", "W/m^2 K", "%", "°C". */
export function parseUnit(text: string | undefined): { factor: number; unit: string; celsius: boolean; label: string } | null {
  const raw = (text ?? "").replace(/\$|\\(?:text|mathrm)|[{}\\]/g, "").trim();
  if (!raw) return null;
  if (raw === "%") return { factor: 0.01, unit: "", celsius: false, label: "%" };
  const s = normalizeExpr(raw).replace(/([A-Za-z])\s*-\s*(?=[A-Za-z])/g, "$1*");
  const per = /^1?\s*\/\s*(.+)$/.exec(s);
  const found = unitAt(per ? per[1] : s, 0, () => false, (usual) => usual);
  if (!found || found.end !== (per ? per[1] : s).length) return null;
  const q = found.unit ? toQuantity(found.unit) : { value: 1, unit: "" };
  if (per) {
    const inverse = found.unit ? toQuantity(math.divide(1, found.unit)) : { value: 1, unit: "" };
    return { factor: inverse.value / found.factor, unit: inverse.unit, celsius: false, label: raw };
  }
  return { factor: q.value * found.factor, unit: q.unit, celsius: found.celsius, label: pretty(raw) };
}

/** "J/kg K" as J/(kg·K), "kohm" as kΩ. */
const pretty = (unit: string) =>
  unit
    .replace(/[oO]hms?/g, "Ω")
    .replace(/°\s*C|\bdegC\b/g, "°C")
    .replace(/^deg(?:rees?)?$/, "°")
    .replace(/\s*[*·⋅-]\s*(?=[A-Za-zΩµ])|(?<=[\w²³])\s+(?=[A-Za-zΩµ])/g, "·")
    .replace(/\/([^/()·]+(?:·[^/()·]+)+)$/, "/($1)");

/** "A, W" or "A and W" for an answer with two values. */
export function unitList(text: string | undefined, count: number): (string | undefined)[] {
  const parts = (text ?? "").replace(/[[\]]/g, "").split(/\s*(?:,|;|\band\b)\s*/).filter(Boolean);
  return parts.length === count ? parts : Array.from({ length: count }, () => (count === 1 ? text : undefined));
}

/** What a student calls "kg m^2 / (s^3 A)". */
const NAMED = ["V", "A", "ohm", "W", "J", "N", "Pa", "1/s", "F", "H", "C", "T", "Wb", "S", "m", "s", "kg", "K", "mol", "m^2", "m^3", "m/s", "m/s^2", "N/m", "N m^2", "kg/m^3", "kg/s", "m^3/s", "J/kg", "J/kg K", "J/K", "W/m^2", "W/m K", "W/m^2 K", "K/W", "m^2 K/W", "V/m", "Pa s", "m^2/s", "N/m^3", "kg m", "kg m^2", "m^4", "mol/m^3", "b", "b/s"];
let byUnit: Map<string, string> | null = null;
const PREFIX: [number, string][] = [[1e9, "G"], [1e6, "M"], [1e3, "k"], [1, ""], [1e-3, "m"], [1e-6, "µ"], [1e-9, "n"], [1e-12, "p"]];
const PREFIXED = new Set(["V", "A", "ohm", "W", "J", "N", "Pa", "F", "H", "C", "b", "b/s", "N/m", "W/m^2"]);

/** 1048576 pages are not 1048600. */
export const plainNumber = (v: number) => (Math.abs(v) < 1e12 && Math.abs(v - Math.round(v)) <= Math.abs(v) * 1e-12 ? String(Math.round(v)) : digits(v));
const digits = (v: number) => (Math.abs(v) >= 1e6 || (Math.abs(v) < 1e-3 && v !== 0) ? v.toExponential(3).replace(/\.?0+e/, "e") : String(Number(v.toPrecision(5))));

/** A value to read: in the unit asked for when it fits, else in a common one. */
export function showQuantity(q: Quantity, asked?: string): string {
  const want = parseUnit(asked);
  if (want && want.unit === q.unit) return `${digits((want.celsius ? q.value - 273.15 : q.value / want.factor))}${want.label.startsWith("°") && want.label.length === 1 ? "" : " "}${want.label}`;
  if (!q.unit) return plainNumber(q.value);
  byUnit ??= new Map([...NAMED].reverse().map((n) => [parseUnit(n)!.unit, n]));
  const name = byUnit.get(q.unit);
  if (!name) return `${digits(q.value)} ${q.unit}`;
  const size = Math.abs(q.value);
  // 30 ns and 43 mm, but not 5 km or 2 ks.
  const small = (name === "s" || name === "m") && size > 0 && size < 0.1;
  const [scale, prefix] = ((PREFIXED.has(name) || small) && PREFIX.find(([f]) => size >= f * 0.9999)) || [1, ""];
  return `${digits(q.value / scale)} ${prefix}${pretty(name)}`;
}

/** "20000 (kg m)/(s^2 A)" is no answer to anything: some letter was taken for a unit. */
export function oddUnit(q: Quantity): boolean {
  return q.unit !== "" && showQuantity(q).endsWith(` ${q.unit}`) && /\/|\s/.test(q.unit);
}

/** The asked unit measures the same kind of thing as the value. */
export function fits(q: Quantity, asked: string | undefined): boolean | null {
  const want = parseUnit(asked);
  return want ? want.unit === q.unit : null;
}

export interface Ran {
  quantity?: Quantity;
  /** Every value of "[a, b]". */
  list?: Quantity[];
}

/** Pulls "D = 100 mm / 1000" back to 100 mm: the unit already says it. */
const converted = (expr: string) =>
  expr.replace(/^\s*([\d.]+)\s*(mm|cm|km|kN|kPa|kW|mA|kV|kohm|g|mL|ms|MPa)\s*(\/|\*)\s*(1e-?\d+|10\^\(?-?\d+\)?|10+)\s*$/, (all, n: string, unit: string, op: string, by: string) => {
    const f = Number(by.startsWith("10^") ? 10 ** Number(by.slice(3).replace(/[()]/g, "")) : by) ** (op === "/" ? -1 : 1);
    const real = unit === "g" ? 1e-3 : (parseUnit(unit)?.factor ?? 0);
    return Math.abs(f / real - 1) < 1e-9 ? `${n} ${unit}` : all;
  });

/**
 * A calculator that remembers names: "I = 12 V / (6 kohm)", then
 * "I^2 * 4 kohm". It throws with the reason when a line cannot be run.
 */
export class UnitCalculator {
  private scope: Record<string, unknown> = {};
  /** Names that some line sets, whether or not it could be run. */
  private names: Set<string>;

  /** @param open letters that stand for something without a value, and never for a unit */
  constructor(private open: string[] = []) {
    this.names = new Set(open);
  }

  has = (name: string) => this.names.has(name) || Object.hasOwn(this.scope, name);

  /** Remember a value that was worked out elsewhere. */
  set(name: string, q: Quantity) {
    this.scope[name] = q.unit ? math.multiply(q.value, makeUnit(`1 ${q.unit}`)) : q.value;
  }

  /** The line in SI numbers, for SymPy. Lines have to come in order. */
  si(line: string): string {
    const { left, expr } = split(line);
    const out = left + (left ? " " : "") + readUnits(converted(expr), this.has).si;
    for (const n of left.replace(/\(.*/, "").match(/[A-Za-z]\w*/g) ?? []) this.names.add(n);
    return out;
  }

  run(line: string, unit?: string): Ran {
    const { name, expr } = split(line);
    if (!expr || expr.length > 600) throw new Error("Expression too long");
    const inside = /^\s*\[([^[\]]*)\]\s*$/.exec(expr);
    if (inside) {
      const items = topLevel(inside[1]);
      const units = unitList(unit, items.length);
      return { list: items.map((x, i) => toQuantity(this.value(x, units[i]))) };
    }
    const v = this.value(converted(expr), unit);
    const quantity = toQuantity(v);
    if (!Number.isFinite(quantity.value)) throw new Error("the result is not a finite number");
    if (name) this.scope[name] = v;
    return { quantity };
  }

  /** Where "20 N/A" can be read two ways, take the one that gives the unit asked for. */
  private value(expr: string, unit?: string): unknown {
    let firstError: unknown;
    let usual: unknown;
    let open = 0;
    for (let mask = 0; mask < 2 ** Math.min(open, 3) || mask === 0; mask++) {
      let i = 0;
      const read = readUnits(expr, this.has, (u) => ((mask >> i++) & 1 ? !u : u));
      open = i;
      try {
        const v = run(read, this.scope);
        const good = fits(toQuantity(v), unit);
        if (good !== false) return v;
        usual ??= v;
      } catch (e) {
        if (e instanceof UndefinedName && e.names.some((n) => this.open.includes(n))) throw e;
        firstError ??= e;
      }
    }
    if (usual !== undefined) return usual;
    throw firstError;
  }
}

function split(line: string): { left: string; name?: string; expr: string } {
  const m = /^(\s*(?:([A-Za-z]\w*)|[A-Za-z]\w*(?:\s*,\s*[A-Za-z]\w*)+|[A-Za-z]\w*\([^()]*\))\s*=(?!=))([\s\S]+)$/.exec(line);
  return m ? { left: m[1], name: m[2], expr: m[3] } : { left: "", expr: line };
}

function topLevel(text: string): string[] {
  const out = [""];
  let depth = 0;
  for (const ch of text) {
    if ("([".includes(ch)) depth++;
    if (")]".includes(ch)) depth--;
    if (ch === "," && depth === 0) out.push("");
    else out[out.length - 1] += ch;
  }
  return out.map((x) => x.trim()).filter(Boolean);
}
