import { renderInline, renderMarkdown } from "@/lib/markdown";

/** Markdown + LaTeX. Safe: model HTML is escaped in renderMarkdown. */
export function Md({ text, inline = false, className }: { text: string; inline?: boolean; className?: string }) {
  const html = inline ? renderInline(text) : renderMarkdown(text);
  if (inline) return <span className={className} dangerouslySetInnerHTML={{ __html: html }} />;
  return <div className={`md ${className ?? ""}`} dangerouslySetInnerHTML={{ __html: html }} />;
}
