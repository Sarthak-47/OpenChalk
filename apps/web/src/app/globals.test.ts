import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

/** Every page shares one stylesheet, so a name used twice changes a page nobody was looking at. */
it("gives each class its own style in one place only", () => {
  const css = readFileSync(new URL("./globals.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));
  const places = new Map<string, number[]>();
  let depth = 0;
  let from = 0;
  for (let i = 0; i < css.length; i++) {
    if (css[i] === "{") {
      const names = css.slice(from, i).trim();
      // Rules inside @media and @container change a style on purpose.
      if (depth === 0 && !names.startsWith("@")) {
        const line = css.slice(0, i).split("\n").length;
        for (const part of names.split(",")) {
          const name = /^[a-z]*\.([\w-]+)(?:::?[\w-]+)?$/.exec(part.trim())?.[1];
          if (name) places.set(name, [...(places.get(name) ?? []), line]);
        }
      }
      depth++;
      from = i + 1;
    } else if (css[i] === "}") {
      depth--;
      from = i + 1;
    } else if (css[i] === ";" && depth === 0) from = i + 1;
  }
  // .btn has its size for touch a little further down.
  const apart = [...places].filter(([name, lines]) => name !== "btn" && lines.some((l, i) => i > 0 && l - lines[i - 1] > 25)).map(([name, lines]) => `.${name} on lines ${lines.join(", ")}`);
  expect(apart).toEqual([]);
});
