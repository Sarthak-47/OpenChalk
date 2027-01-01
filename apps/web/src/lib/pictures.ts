/** A picture in the text of a card: ![what it is](picture:its id in the library). */
const MARK = /!\[([^\]\n]*)\]\(picture:([^)\s]+)\)/g;

export const pictureMark = (id: string, words = "") => `![${words.replace(/[[\]\n]/g, " ").trim()}](picture:${id})`;
export const picturesIn = (text: string): string[] => [...text.matchAll(MARK)].map((m) => m[2]);
export const withPictures = (text: string, swap: (id: string, words: string) => string) => text.replace(MARK, (_, words, id) => swap(id, words));
export const withoutPictures = (text: string) => withPictures(text, () => "").replace(/\n{3,}/g, "\n\n").trim();

/** The text before, between and after the pictures. */
export function piecesOf(text: string): ({ text: string } | { id: string; words: string })[] {
  const out: ReturnType<typeof piecesOf> = [];
  let at = 0;
  for (const m of text.matchAll(MARK)) {
    if (text.slice(at, m.index).trim()) out.push({ text: text.slice(at, m.index) });
    out.push({ id: m[2], words: m[1] });
    at = m.index + m[0].length;
  }
  if (text.slice(at).trim() || !out.length) out.push({ text: text.slice(at) });
  return out;
}
