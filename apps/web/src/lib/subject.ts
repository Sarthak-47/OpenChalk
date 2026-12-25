/**
 * Does this material work with numbers and formulas? A tutor told to always
 * give "a small example with real numbers" invents sums for art history.
 */
const SIGNS = /[=≈≤≥√∫∑±∂∇]|\\(?:frac|sum|int|sqrt|cdot|times|partial)\b|\b\d+(?:[.,]\d+)?\s?(?:k|M|m|µ|G|n)?(?:m|g|V|A|W|Hz|K|°C|Pa|N|J|mol|Ω|F|s|bar|L|eV)\b(?!')/g;

export function isQuantitative(text: string): boolean {
  if (!text.trim()) return false;
  // Two a page: one equation in an essay does not make it physics.
  return (text.match(SIGNS)?.length ?? 0) >= Math.max(2, text.length / 1200);
}

export const MATHS_STYLE = `The student is most likely an engineering student. Use LaTeX for all maths ($...$ inline, $$...$$ display). Keep units on every quantity. Prefer formulas, worked numbers and derivation steps over vague prose.`;
export const WORDS_STYLE = `This subject is mostly about ideas, not sums. Work with its terms, reasons, examples and the evidence the material gives. Do not invent figures, formulas or calculations. Should a formula appear in the passages, write it in LaTeX between $ signs.`;
export const styleFor = (text: string) => (isQuantitative(text) ? MATHS_STYLE : WORDS_STYLE);
