import { topicKey } from "./exam-map";

/** Words of topics that do not tell two of them apart. */
const PLAIN = new Set(["law", "theorem", "rule", "method", "of", "the", "and", "in", "for", "a", "an", "to", "basic", "introduction", "analysis", "theory"]);

/**
 * Cards in an order that mixes the topics. Ten cards on one topic in a row are
 * answered from the one before; mixed, each has to be recognised first, as in an
 * exam. The cards that have waited longest still come early, and topics that are
 * easily mixed up (they share a word) are put next to each other.
 */
export function mixTopics<T extends { tag: string | null }>(cards: T[]): T[] {
  const left = cards.map((card) => ({ card, key: topicKey(card.tag ?? "") }));
  const count = new Map<string, number>();
  for (const { key } of left) count.set(key, (count.get(key) ?? 0) + 1);
  const words = new Map([...count.keys()].map((k) => [k, k.split(" ").filter((w) => !PLAIN.has(w))]));
  const alike = (a: string, b: string) => words.get(a)?.some((w) => words.get(b)!.includes(w)) ?? false;
  const out: T[] = [];
  let last: string | undefined;
  while (left.length) {
    // A topic with more than half of what is left has to go now, or it ends up in a row.
    const crowded = [...count].find(([k, n]) => k !== last && n > left.length / 2)?.[0];
    const other = (x: { key: string }) => x.key !== last;
    const near = left.slice(0, 8).findIndex((x) => other(x) && last !== undefined && alike(x.key, last));
    const at = crowded !== undefined ? left.findIndex((x) => x.key === crowded) : near >= 0 ? near : left.findIndex(other);
    const [next] = left.splice(Math.max(0, at), 1);
    out.push(next.card);
    last = next.key;
    count.set(last, count.get(last)! - 1);
  }
  return out;
}
