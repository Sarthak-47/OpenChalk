import { skeletonize, type P } from "@/lib/whiteboard/glyph";

/**
 * Turns what is on the board (words, KaTeX maths, SVG labels) into pen
 * strokes in writing order, in board coordinates. The glyphs themselves stay
 * as they are; the strokes are the mask that uncovers them, so the ink
 * appears exactly where the chalk has been.
 */

export interface PenStroke {
  pts: P[];
  /** Width of ink this stroke uncovers. */
  width: number;
}

const EM = 96;
const PAD = 48;

interface Glyph {
  /** In ems, from the start of the baseline. */
  strokes: P[][];
  thickness: number;
  ascent: number;
  descent: number;
}

const cache = new Map<string, Glyph>();
let canvas: HTMLCanvasElement | null = null;

function glyphOf(ch: string, font: string): Glyph {
  const key = `${font}|${ch}`;
  const known = cache.get(key);
  if (known) return known;
  canvas ??= document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.font = font;
  const m = ctx.measureText(ch);
  const left = Math.ceil(Math.max(0, m.actualBoundingBoxLeft)) + PAD / 4;
  const up = Math.ceil(m.actualBoundingBoxAscent) + 4;
  const w = Math.max(8, Math.ceil(left + m.actualBoundingBoxRight) + 4);
  const h = Math.max(8, Math.ceil(up + m.actualBoundingBoxDescent) + 4);
  canvas.width = w;
  canvas.height = h;
  ctx.font = font;
  ctx.fillStyle = "#000";
  ctx.fillText(ch, left, up);
  const data = ctx.getImageData(0, 0, w, h).data;
  const px = new Uint8Array(w * h);
  for (let i = 0; i < px.length; i++) px[i] = data[i * 4 + 3] > 110 ? 1 : 0;
  const { strokes, thickness } = skeletonize(px, w, h);
  const g: Glyph = {
    strokes: strokes.map((s) => s.map(([x, y]): P => [(x + 0.5 - left) / EM, (y + 0.5 - up) / EM])),
    thickness: thickness / EM,
    ascent: m.fontBoundingBoxAscent / EM,
    descent: m.fontBoundingBoxDescent / EM,
  };
  cache.set(key, g);
  return g;
}

const fontOf = (cs: CSSStyleDeclaration) => `${cs.fontStyle} ${cs.fontWeight} ${EM}px ${cs.fontFamily}`;
const blank = /[\s\u200b\u2061\u2062\u2063]/;

type Leaf = { text: Text } | { box: Element };

const top = (e: Element) => {
  // A KaTeX list row starts with an empty strut; measure what is written.
  let y = Infinity;
  for (const k of e.querySelectorAll("*")) {
    const r = k.getBoundingClientRect();
    if (r.height > 0 && !k.classList.contains("pstrut") && !k.classList.contains("strut")) y = Math.min(y, r.top);
  }
  return y === Infinity ? e.getBoundingClientRect().top : y;
};

/** Everything that gets written, in the order a person would write it. */
function leaves(node: Node, out: Leaf[]): void {
  if (node instanceof Text) {
    out.push({ text: node });
    return;
  }
  if (!(node instanceof Element)) return;
  const c = node.classList;
  if (c.contains("katex-mathml") || c.contains("pstrut") || c.contains("strut") || c.contains("vlist-s")) return;
  if (node.tagName.toLowerCase() === "svg" || c.contains("frac-line") || c.contains("overline-line") || c.contains("underline-line") || c.contains("hline") || c.contains("vertical-separator")) {
    out.push({ box: node });
    return;
  }
  if (c.contains("mtable")) {
    // Matrices go row by row, not column by column.
    const cols = [...node.children].map((col) => {
      const list = col.querySelector(".vlist");
      return list ? [...list.children].sort((a, b) => top(a) - top(b)) : [];
    });
    const rows = Math.max(0, ...cols.map((x) => x.length));
    for (let r = 0; r < rows; r++) for (const col of cols) if (col[r]) leaves(col[r], out);
    for (const col of node.children) if (!col.querySelector(".vlist")) leaves(col, out);
    return;
  }
  let kids = [...node.childNodes];
  if (c.contains("vlist")) {
    // KaTeX stacks from the bottom up. Write fractions from the top down, but
    // an accent after its letter, and limits after their sum sign.
    const rows = kids.filter((k): k is Element => k instanceof Element);
    const host = node.closest(".accent, .op-limits, .munder, .mover, .mfrac, .sqrt, .msupsub");
    if (host?.classList.contains("accent")) rows.sort((a, b) => top(b) - top(a));
    else rows.sort((a, b) => top(a) - top(b));
    if (host?.classList.contains("op-limits")) {
      const big = rows.findIndex((r) => r.querySelector(".op-symbol, .mop"));
      if (big > 0) rows.push(...rows.splice(0, big).reverse());
    }
    kids = rows;
  }
  for (const k of kids) leaves(k, out);
}

/** Fetch the maths fonts before the first equation, so its size is known at once. */
export const warmFonts = (): void => void boardFonts();

export async function boardFonts(): Promise<void> {
  const all: Promise<unknown>[] = [];
  for (const f of ["KaTeX_Main", "italic 400 KaTeX_Math", "KaTeX_Size1", "KaTeX_Size2", "KaTeX_AMS"]) {
    const [family, ...style] = f.split(" ").reverse();
    all.push(document.fonts.load(`${style.reverse().join(" ")} 40px ${family}`.trim()).catch(() => []));
  }
  const hand = getComputedStyle(document.documentElement).getPropertyValue("--hand");
  for (const w of [400, 700]) all.push(document.fonts.load(`${w} 34px ${getComputedStyle(document.body).getPropertyValue("--hand") || hand}`).catch(() => []));
  await Promise.all(all);
}

/** Load the fonts a node uses, so the pen follows the real letters. */
export async function fontsReady(root: Element): Promise<void> {
  const fonts = new Map<string, string>();
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const el = walk.currentNode.parentElement;
    const text = walk.currentNode.textContent ?? "";
    if (el && text.trim()) {
      const f = fontOf(getComputedStyle(el));
      fonts.set(f, (fonts.get(f) ?? "") + text);
    }
  }
  await Promise.all([...fonts].map(([f, t]) => document.fonts.load(f, t).catch(() => [])));
}

/** Strokes for written text and maths. `origin` is where `frame` sits on the board. */
export function writingStrokes(root: Element, frame: Element, origin: { x: number; y: number; w: number }): PenStroke[] {
  const f = frame.getBoundingClientRect();
  if (!f.width) return [];
  const k = origin.w / f.width;
  const bx = (x: number) => origin.x + (x - f.left) * k;
  const by = (y: number) => origin.y + (y - f.top) * k;
  const list: Leaf[] = [];
  leaves(root, list);
  const out: PenStroke[] = [];
  const range = document.createRange();
  for (const leaf of list) {
    if ("box" in leaf) {
      const r = leaf.box.getBoundingClientRect();
      if (!r.width && !r.height) continue;
      const [x0, y0, x1, y1] = [bx(r.left), by(r.top), bx(r.right), by(r.bottom)];
      const [w, h] = [x1 - x0, y1 - y0];
      if (leaf.box.closest(".sqrt") && leaf.box.closest(".hide-tail")) {
        // Root sign: tick, down, up, then the bar.
        const s = Math.min(h * 0.55, 0.85 * 40 * (h / Math.max(h, 40)));
        out.push({ pts: [[x0, y0 + h * 0.62], [x0 + s * 0.3, y0 + h * 0.52], [x0 + s * 0.55, y1 - 2], [x0 + s, y0 + 2], [x1, y0 + 2]], width: Math.max(9, h * 0.16) });
      } else if (w >= h) out.push({ pts: [[x0, (y0 + y1) / 2], [x1, (y0 + y1) / 2]], width: h + 6 });
      else out.push({ pts: [[(x0 + x1) / 2, y0], [(x0 + x1) / 2, y1]], width: w + 6 });
      continue;
    }
    const el = leaf.text.parentElement;
    if (!el) continue;
    const font = fontOf(getComputedStyle(el));
    const text = leaf.text.data;
    let i = 0;
    for (const ch of text) {
      const from = i;
      i += ch.length;
      if (blank.test(ch)) continue;
      range.setStart(leaf.text, from);
      range.setEnd(leaf.text, i);
      const r = range.getBoundingClientRect();
      if (!r.height) continue;
      const g = glyphOf(ch, font);
      const em = (r.height * k) / (g.ascent + g.descent);
      const base = by(r.top) + g.ascent * em;
      const x = bx(r.left);
      for (const s of g.strokes) out.push({ pts: s.map(([a, b]): P => [x + a * em, base + b * em]), width: g.thickness * em * 1.3 + 2.5 });
    }
  }
  return out;
}

/** Strokes for SVG labels, already in board coordinates. */
export function labelStrokes(texts: SVGTextElement[]): PenStroke[] {
  const out: PenStroke[] = [];
  for (const t of texts) {
    const cs = getComputedStyle(t);
    const font = fontOf(cs);
    const em = parseFloat(cs.fontSize);
    let i = 0;
    for (const ch of t.textContent ?? "") {
      const from = i;
      i += ch.length;
      if (blank.test(ch) || from >= t.getNumberOfChars()) continue;
      const p = t.getStartPositionOfChar(from);
      const g = glyphOf(ch, font);
      for (const s of g.strokes) out.push({ pts: s.map(([a, b]): P => [p.x + a * em, p.y + b * em]), width: g.thickness * em * 1.3 + 2.5 });
    }
  }
  return out;
}

export const pathOf = (pts: P[]) => pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");
