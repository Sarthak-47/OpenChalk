import { describe, expect, it } from "vitest";
import { parseCards } from "./import";
import { toAnkiText, toCsv, type CardRow } from "./cards";

describe("flashcard import", () => {
  it("reads Anki plain-text exports with maths and tags", () => {
    const txt = "#separator:tab\n#html:true\n#tags column:3\nOhm's law\t\\(V = IR\\)<br>for ohmic conductors\tcircuits\nKCL\tSum of currents at a node is zero\tcircuits kcl\n";
    const { cards, format } = parseCards(txt, "deck.txt");
    expect(format).toBe("Anki");
    expect(cards).toEqual([
      { front: "Ohm's law", back: "$V = IR$\nfor ohmic conductors", tag: "circuits" },
      { front: "KCL", back: "Sum of currents at a node is zero", tag: "circuits kcl" },
    ]);
  });

  it("reads Quizlet exports (tab and dash styles)", () => {
    expect(parseCards("Resistance\tOpposition to current\nCapacitance\tCharge per volt\n").cards).toHaveLength(2);
    const dash = parseCards("Resistance - Opposition to current\nInductance - Flux linkage per amp\n");
    expect(dash.format).toBe("Quizlet");
    expect(dash.cards[1]).toEqual({ front: "Inductance", back: "Flux linkage per amp" });
  });

  it("reads CSV with a header, quotes and multi-line cells", () => {
    const csv = 'front,back,tag\n"Thevenin, step 1","Turn off sources:\nshort V, open I",network\n';
    expect(parseCards(csv, "cards.csv").cards).toEqual([{ front: "Thevenin, step 1", back: "Turn off sources:\nshort V, open I", tag: "network" }]);
  });

  it("round-trips OpenChalk's own exports", () => {
    const rows = [{ id: "1", kind: "basic", front: "Ohm's law", back: "$V = IR$", steps: null, tag: "circuits", citation: null }] as unknown as CardRow[];
    expect(parseCards(toCsv(rows), "x.csv").cards[0]).toMatchObject({ front: "Ohm's law", back: "$V = IR$" });
    expect(parseCards(toAnkiText(rows, "Deck"), "x.txt").cards[0]).toMatchObject({ front: "Ohm's law", back: "$V = IR$", tag: "circuits" });
    expect(parseCards(JSON.stringify([{ front: "a", back: "b" }]), "x.json").cards).toEqual([{ front: "a", back: "b", tag: undefined }]);
  });
});
