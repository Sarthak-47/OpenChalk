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
  renderer: {
    html({ text }) {
      return escapeHtml(text);
    },
    link({ href, text }) {
      const safe = /^(https?:|mailto:|#|\/)/i.test(href) ? href : "#";
      return `<a href="${escapeHtml(safe)}" target="_blank" rel="noreferrer noopener">${text}</a>`;
    },
    image({ text }) {
      return escapeHtml(text);
    },
  },
});

function renderMath(tex: string, display: boolean): string {
  return katex.renderToString(tex, { displayMode: display, throwOnError: false, strict: "ignore", trust: false, output: "html" });
}

/** Swap math out before Markdown runs (so _ and * inside it survive), then back in. */
export function renderMarkdown(src: string): string {
  const slots: string[] = [];
  const hold = (html: string) => `\u0000${slots.push(html) - 1}\u0000`;
  const text = src
    .replace(/\$\$([\s\S]+?)\$\$/g, (_, m) => hold(renderMath(m, true)))
    .replace(/\\\[([\s\S]+?)\\\]/g, (_, m) => hold(renderMath(m, true)))
    .replace(/\\\(([\s\S]+?)\\\)/g, (_, m) => hold(renderMath(m, false)))
    .replace(/(^|[^\\$])\$([^$\n]+?)\$(?!\d)/g, (_, pre, m) => pre + hold(renderMath(m, false)));
  const html = marked.parse(text, { async: false }) as string;
  return html.replace(/\u0000(\d+)\u0000/g, (_, i) => slots[Number(i)]);
}

export function renderInline(src: string): string {
  return renderMarkdown(src).replace(/^<p>([\s\S]*)<\/p>\s*$/, "$1");
}

export function renderLatex(tex: string, display = true): string {
  return renderMath(tex, display);
}
