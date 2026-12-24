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

/** Swap math out before Markdown runs (so _ and * inside it survive), then back in. */
export function renderMarkdown(src: string): string {
  const slots: { source: string; html: string }[] = [];
  const hold = (source: string, tex: string, display: boolean) => `\uE000${slots.push({ source, html: renderMath(tex, display) }) - 1}\uE000`;
  const text = src
    .replace(/\uE000/g, "")
    .replace(/\$\$([\s\S]+?)\$\$/g, (all, m) => hold(all, m, true))
    .replace(/\\\[([\s\S]+?)\\\]/g, (all, m) => hold(all, m, true))
    .replace(/\\\(([\s\S]+?)\\\)/g, (all, m) => hold(all, m, false))
    .replace(/(^|[^\\$])\$([^$\n]+?)\$(?!\d)/g, (_, pre, m) => pre + hold(`$${m}$`, m, false));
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
