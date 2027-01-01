import katex from "katex";
import { Marked } from "marked";

/**
 * Markdown with LaTeX for notes, cards and tutor replies. Raw HTML from the
 * model is escaped, never rendered, so uploaded files cannot inject markup.
 */

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const marked = new Marked({
  gfm: true,
  breaks: true,
  tokenizer: {
    // "0.9*x + 0.5*y" is a product, not emphasis. False means "decide as usual".
    emStrong(src, _masked, before = "") {
      return /^\*[\w([\uE000]/.test(src) && /[\w)\]\uE000]/.test(before) ? undefined : false;
    },
  },
  renderer: {
    html({ text }) {
      return escapeHtml(text);
    },
    link({ href, tokens }) {
      const safe = /^(https?:|mailto:|#|\/)/i.test(href) ? href : "#";
      return `<a href="${escapeHtml(safe)}" target="_blank" rel="noreferrer noopener">${this.parser.parseInline(tokens)}</a>`;
    },
    image({ text }) {
      return escapeHtml(text);
    },
  },
});

function renderMath(tex: string, display: boolean): string {
  return katex.renderToString(tex, { displayMode: display, throwOnError: false, strict: "ignore", trust: false, output: "htmlAndMathml" });
}

const CODE = /(```[\s\S]*?(?:```|$)|`[^`\n]+`)/;
/**
 * Maths a model forgot to put between dollar signs: V_th, R_{L1}, 600 \Omega, \frac{1}{2}.
 * Not a_b_c, f_x(…) or data_1.csv, which are names in code.
 */
const LOOSE = new RegExp(
  [
    String.raw`(?<![\w\\/.$:-])[A-Za-z]_(?:\{[^{}\s]{1,20}\}|[A-Za-z0-9]{1,4})(?![\w([]|\.\w)`,
    String.raw`(?<![\w\\/.$:-])\\(?:alpha|beta|gamma|delta|epsilon|varepsilon|eta|theta|kappa|lambda|mu|nu|pi|rho|sigma|tau|phi|varphi|chi|psi|omega|Gamma|Delta|Theta|Lambda|Sigma|Phi|Psi|Omega|times|cdot|approx|leq?|geq?|neq|pm|infty|rightarrow)(?:_(?:\{[^{}\s]{1,20}\}|[A-Za-z0-9]))?(?![A-Za-z{^_])`,
    String.raw`\\[dt]?frac\{[^{}$\n]{1,60}\}\{[^{}$\n]{1,60}\}`,
  ].join("|"),
  "g",
);
const braced = (tex: string) => tex.replace(/_([A-Za-z0-9]{2,})/g, "_{$1}");

/** Swap math out before Markdown runs (so _ and * inside it survive), then back in. */
export function renderMarkdown(src: string): string {
  const slots: { source: string; html: string }[] = [];
  const hold = (source: string, tex: string, display: boolean) => `\uE000${slots.push({ source, html: renderMath(tex, display) }) - 1}\uE000`;
  const text = src
    .replace(/\uE000/g, "")
    .replace(/\$\$([\s\S]+?)\$\$/g, (all, m) => hold(all, m, true))
    .replace(/\\\[([\s\S]+?)\\\]/g, (all, m) => hold(all, m, true))
    .replace(/\\\(([\s\S]+?)\\\)/g, (all, m) => hold(all, m, false))
    .replace(/(^|[^\\$])\$([^$\n]+?)\$(?!\d)/g, (_, pre, m) => pre + hold(`$${m}$`, m, false))
    .split(CODE)
    .map((part, i) => (i % 2 ? part : part.replace(LOOSE, (all) => hold(all, braced(all), false))))
    .join("");
  const html = marked.parse(text, { async: false }) as string;
  // Inside a tag (a link's address, a code block's language) only the escaped source may go back.
  // Text and attributes are escaped by now, so every < starts a tag and every > ends one.
  return html
    .replace(/<[^>]*>/g, (tag) => tag.replace(/\uE000(\d+)\uE000/g, (_, i) => escapeHtml(slots[Number(i)].source)))
    .replace(/\uE000(\d+)\uE000/g, (_, i) => slots[Number(i)].html);
}

export function renderInline(src: string): string {
  return renderMarkdown(src).replace(/^<p>([\s\S]*)<\/p>\s*$/, "$1");
}
