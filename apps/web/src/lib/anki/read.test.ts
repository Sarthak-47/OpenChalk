import { readFileSync } from "node:fs";
import { State } from "ts-fsrs";
import { describe, expect, it } from "vitest";
import { deckName, readPackage } from "./read";
import { cloze, fill, toText } from "./template";

// Made by Anki 26.11 itself from the same cards: the old format, the new one, and the new one without progress.
const deck = (name: string) => readPackage(new Uint8Array(readFileSync(new URL(`./fixtures/${name}.apkg`, import.meta.url))), new Date("2027-01-02T12:00:00Z"));

describe.each(["old", "new"])("an Anki package in the %s format", (format) => {
  it("gives every card, as its template shows it", async () => {
    const { cards } = await deck(format);
    const text = cards.map((c) => [c.kind, c.front, c.back, c.tag]);
    expect(text).toEqual([
      ["basic", "State **Ohm's law**", "$V = IR$\nfor a < b", "Circuits"],
      ["basic", "Capacitance", "Charge per volt", "Circuits"],
      ["basic", "Charge per volt", "Capacitance", "Circuits"],
      ["basic", "Unit of flux", "Weber", "Circuits"],
      ["cloze", "The ____ law says energy is conserved.", "The **first** law says energy is conserved.\n\nAlso for open systems", "Thermo"],
      ["cloze", "The first law says energy is ____ (kept?).", "The first law says energy is **conserved**.\n\nAlso for open systems", "Thermo"],
      ["basic", "Name this part\n\n![](picture:circuit.png)", "A resistor", "Circuits"],
      ["basic", "Only a picture that is missing\n(picture: gone.png)", "Still here", "Circuits"],
      ["occlusion", "Parts of a pump", "From the lab", "Thermo"],
      ["occlusion", "Parts of a pump", "From the lab", "Thermo"],
    ]);
  });
  it("brings the pictures, and the covers on them", async () => {
    const { cards, pictures } = await deck(format);
    expect([...pictures].map(([n, p]) => [n, p.mime])).toEqual([["circuit.png", "image/png"], ["pump%20diagram.png", "image/png"]]);
    const o = cards.at(-1)!.occlusion!;
    expect(o).toMatchObject({ image: "pump%20diagram.png", target: 1 });
    expect(o.boxes[0]).toEqual({ x: 0.1, y: 0.2, w: expect.closeTo(0.3), h: expect.closeTo(0.4) });
    expect(o.boxes[1].w).toBeCloseTo(0.2);
  });
  it("keeps what was learned", async () => {
    const { cards, learned } = await deck(format);
    expect(learned).toBe(3);
    const [known, started] = cards;
    expect(known.fsrs).toMatchObject({ state: State.Review, stability: 12, difficulty: 5 });
    expect(known.fsrs!.due.toISOString()).toBe("2027-01-12T22:30:00.000Z");
    expect(started.fsrs).toMatchObject({ state: State.Learning, stability: 0.212, difficulty: 6.413, reps: 1 });
    expect(cards[2].fsrs).toBeUndefined();
  });
});

it("names a subject after the deck", async () => {
  expect((await deck("new")).name).toBe("Engineering");
  expect([["A::B"], ["A::B", "A::C"], ["A", "B"], ["Default"], []].map(deckName)).toEqual(["B", "A", "From Anki", "From Anki", "From Anki"]);
});
it("starts from nothing when a deck comes without progress", async () => {
  const d = await deck("new-plain");
  expect([d.cards.length, d.learned]).toEqual([10, 0]);
});
it("says so when the file is something else", async () => {
  await expect(readPackage(new TextEncoder().encode("front\tback"))).rejects.toThrow("not an Anki package");
});

describe("templates", () => {
  const f = new Map([["Q", "Why?"], ["A", "So."], ["Empty", "<br>"], ["Hint", "think"]]);
  it("follows conditions, and hides what would give the answer away", () => {
    expect(fill("{{Q}}{{#Empty}} no{{/Empty}}{{^Empty}} yes{{/Empty}}{{#Q}}{{#A}}!{{/A}}{{/Q}} {{hint:Hint}}{{type:A}}{{Unknown}}", f, { back: false })).toBe("Why? yes! ");
    expect(fill("{{FrontSide}}<hr id=answer>{{A}} {{hint:Hint}}<style>.a{}</style>", f, { back: true })).toBe("<hr id=answer>So. think");
  });
  it("reads gaps inside gaps, and gaps in maths", () => {
    expect(cloze("{{c1::a {{c2::b}} c}} d", { gap: 2, back: false })).toBe("a ____ c d");
    expect(cloze("{{c1::a {{c2::b}} c}} d", { gap: 1, back: true })).toBe("<b>a b c</b> d");
    expect(cloze("\\(E = {{c1::\\frac{m}{2}}} v\\)", { gap: 1, back: false })).toBe("\\(E = \\boxed{\\;?\\;} v\\)");
    expect(cloze("\\(E = {{c1::\\frac{m}{2}}} v\\)", { gap: 1, back: true })).toBe("\\(E = \\frac{m}{2} v\\)");
    expect(cloze("{{c1::never closed", { gap: 1, back: false })).toBe("{{c1::never closed");
  });
  it("keeps code as it was typed", () => {
    expect(toText('<pre><code class="c">int *p;\nif (a &lt; b) {<br>&nbsp;&nbsp;f();\n}</code></pre>so <code>x &lt; *y</code>')).toBe("```\nint *p;\nif (a < b) {\n  f();\n}\n```\n\nso `x < *y`");
    expect(toText("<div><pre><div>    a = 1</div><div>b = a*2*3</div></pre></div>")).toBe("```\n    a = 1\nb = a*2*3\n```");
  });
  it("turns web pages into text", () => {
    expect(toText("<ul><li>one</li><li>two</li></ul>")).toBe("- one\n- two");
    expect(toText("<table><tr><td>a</td><td>b</td></tr></table>")).toBe("a b");
    expect(toText("<table><tr><th>a</th><th>b</th></tr><tr><td>1|2</td></tr></table>")).toBe("| a | b |\n| --- | --- |\n| 1/2 |  |");
    expect(toText("<ol><li>one</li><li>two</li></ol>after")).toBe("1. one\n2. two\n\nafter");
    expect(toText("# include &lt;stdio.h&gt;<br>1986. A year<br>1. a<br>2. b")).toBe("\\# include <stdio.h>\n1986\\. A year\n1. a\n2. b");
    expect(toText("&alpha; &rarr; &#946;&nbsp;&le; &amp;alpha; &lt;")).toBe("α → β ≤ &alpha; <");
    expect(toText('<img alt="x" src="a%20b (1).png"> [sound:a.mp3]')).toBe("![](picture:a%20b%20%281%29.png)");
  });
});
