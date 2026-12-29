import katex from "katex";
import type { Draw } from "./events";
import { subscripts } from "./shapes";

/**
 * Everything on the board that is writing (words and maths) as HTML. Diagrams
 * are drawn from geometry instead; see shapes.ts.
 */

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const tex = (latex: string, display = true): string => {
  const source = latex.replace(/^\s*\$+|\$+\s*$/g, "");
  try {
    return katex.renderToString(source, { displayMode: display, throwOnError: true, strict: "ignore", output: "html" });
  } catch {
    // Not valid LaTeX: what it says, without the commands, rather than red source code.
    return esc(source.replace(/\\(?:text|mathrm|mathbf|textbf|operatorname)\b/g, "").replace(/\\(?:rightarrow|to|implies|Rightarrow)\b/g, "→").replace(/\\([_%#&$])/g, "$1").replace(/\\[A-Za-z]+|\\[^A-Za-z]|[{}$\\]/g, " ").replace(/\s+/g, " ").trim());
  }
};

/** Words, with any $maths$ in them set as maths. */
function words(text: string): string {
  return text
    .split(/(\$[^$]+\$)/)
    .map((part) => (part.length > 2 && part.startsWith("$") && part.endsWith("$") ? tex(part.slice(1, -1), false) : subscripts(part).map((p) => (p.sub ? `<sub>${esc(p.text)}</sub>` : esc(p.text))).join("")))
    .join("");
}

const YELLOW = "#f6d565";
/** A cell may be a number, a symbol or a word. */
const cell = (s: string) => (/^[A-Za-z][A-Za-z ,.'-]{2,}$/.test(s) ? `\\text{${s}}` : s.replace(/^\$|\$$/g, ""));

export function matrixLatex(d: Extract<Draw, { shape: "matrix" }>): string {
  const { row, col } = d.highlight ?? {};
  const lit = (r: number, c: number) => (row !== undefined || col !== undefined) && (row === undefined || row === r) && (col === undefined || col === c);
  const body = d.rows.map((cells, r) => cells.map((v, c) => (lit(r, c) ? `\\textcolor{${YELLOW}}{${cell(v)}}` : cell(v))).join(" & ")).join(" \\\\ ");
  return `${d.name ? `${d.name.replace(/\s*=\s*$/, "")} = ` : ""}\\begin{bmatrix}${body}\\end{bmatrix}`;
}

/** The HTML for a written item, or null when the shape is a diagram. */
export function writtenHtml(d: Draw): string | null {
  switch (d.shape) {
    case "heading":
      return `<div class="w-head">${words(d.text)}</div>`;
    case "text":
      return `<div class="w-text">${words(d.text)}</div>`;
    case "math":
      return `<div class="w-math">${tex(d.latex)}</div>`;
    case "matrix":
      return `<div class="w-math">${tex(matrixLatex(d))}</div>`;
    case "table":
      return `<div class="w-math w-table">${tex(`\\begin{array}{${"c".repeat(d.headers.length)}} ${d.headers.map((h) => `\\text{${h.replace(/[\\{}$]/g, "")}}`).join(" & ")} \\\\ \\hline ${d.rows.map((r) => r.map(cell).join(" & ")).join(" \\\\ ")} \\end{array}`)}</div>`;
    case "answer":
      return `<div class="w-math w-answer">${tex(d.latex)}</div>`;
    case "list":
      return `<div class="w-text">${d.title ? `<div class="w-title">${words(d.title)}</div>` : ""}${d.items.map((x) => `<div>${words(x)}</div>`).join("")}</div>`;
    case "code":
      return `<div class="w-code">${esc(d.code)}</div>`;
    case "step":
      return `<div class="w-text">${d.n || d.text ? `<div class="w-step">${d.n ? `<b>${d.n}.</b> ` : ""}${words(d.text)}</div>` : ""}</div>${d.latex ? `<div class="w-math w-in">${tex(d.latex)}</div>` : ""}`;
    default:
      return null;
  }
}

/** Roughly how many symbols a formula shows, commands not counted. */
export function visibleLength(latex: string): number {
  return latex
    .replace(/\\(?:begin|end)\{[^}]*\}|\\(?:left|right|text|mathrm|mathbf|displaystyle|quad|,|;|!)/g, "")
    .replace(/\\[a-zA-Z]+/g, "x")
    .replace(/[{}^_&\s\\]/g, "").length;
}
