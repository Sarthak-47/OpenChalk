/**
 * Models write LaTeX inside JSON with single backslashes. "\frac" then parses
 * as a form feed and "rac", and "\sum" does not parse at all. Double every
 * backslash that starts a LaTeX command, and leave real escapes alone.
 */

// Commands that begin like a JSON escape: \n…, \t…, \r…, \b…, \f…, \u…
const LOOKALIKE = new RegExp(
  "^(?:" +
    "n(?:abla|eq?|eg|u|ot|otin|i|mid|earrow|warrow|exists|parallel|leq|geq|subseteq|ormalsize|ewline)" +
    "|t(?:heta|au|ext\\w*|imes|an|anh|o|op|riangle\\w*|frac|ilde|ag|herefore|hinspace|r)" +
    "|r(?:ho|ight\\w*|m|angle|ceil|floor|Vert|vert|brace|eal)" +
    "|b(?:eta|ar|egin|f|ig\\w*|inom|oldsymbol|oxed|mod|ot|ullet|ackslash|ecause|race|etween|matrix|eth|m)" +
    "|f(?:rac|lat|orall|box|rown)" +
    "|u(?:parrow|psilon|nderline|nderbrace|nderset|plus|pdownarrow)" +
    ")(?![a-z])",
);

export function repairLatexJson(s: string): string {
  return s.replace(/\\\\|\\(["/])|\\([\s\S]?)/g, (m, _q, c, at: number) => {
    if (c === undefined) return m;
    if ("bfnrtu".includes(c) && c) {
      const rest = s.slice(at + 1, at + 20);
      if (c === "u" && /^u[0-9a-fA-F]{4}/.test(rest)) return m;
      if (LOOKALIKE.test(rest) || c === "b" || c === "f" || c === "u") return `\\${m}`;
      return m;
    }
    return `\\${m}`;
  });
}

/** Parse JSON a model wrote. */
export function parseModelJson(s: string): unknown {
  return JSON.parse(repairLatexJson(s));
}
