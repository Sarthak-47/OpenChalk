import { describe, expect, it } from "vitest";
import { LineSplitter, parseEventLine } from "./events";

describe("board event stream", () => {
  it("parses a say line", () => {
    expect(parseEventLine('{"t":"say","id":"s1","text":"Ohm\'s law links V, I and R."}')).toMatchObject({ t: "say" });
  });

  it("parses a draw line anchored to a word", () => {
    const e = parseEventLine('{"t":"draw","id":"e1","shape":"math","latex":"V = IR","at":{"say":"s1","word":"law"}}');
    expect(e).toMatchObject({ t: "draw", shape: "math" });
  });

  it("parses engineering diagrams", () => {
    expect(
      parseEventLine('{"t":"draw","id":"f1","shape":"free_body","body":"block","forces":[{"label":"mg","angle_deg":270},{"label":"N","angle_deg":90}]}'),
    ).toMatchObject({ shape: "free_body" });
    expect(
      parseEventLine('{"t":"draw","id":"c1","shape":"circuit","layout":"series","elements":[{"kind":"V","label":"12 V"},{"kind":"R","label":"4 kΩ"}]}'),
    ).toMatchObject({ shape: "circuit" });
    expect(
      parseEventLine(
        '{"t":"draw","id":"b1","shape":"beam","supports":[{"type":"pin","at":0},{"type":"roller","at":1}],"loads":[{"type":"point","at":0.5,"label":"10 kN"}]}',
      ),
    ).toMatchObject({ shape: "beam" });
  });

  it("tolerates trailing commas and code fences from small models", () => {
    expect(parseEventLine('{"t":"clear"},')).toEqual({ t: "clear" });
    expect(parseEventLine("```json")).toBeNull();
  });

  it("drops malformed or unknown lines instead of drawing them", () => {
    expect(parseEventLine("not json")).toBeNull();
    expect(parseEventLine('{"t":"draw","id":"x","shape":"hexagon"}')).toBeNull();
    expect(parseEventLine("")).toBeNull();
  });

  it("splits a stream into whole lines", () => {
    const s = new LineSplitter();
    expect(s.push('{"t":"cl')).toEqual([]);
    expect(s.push('ear"}\n{"t"')).toEqual(['{"t":"clear"}']);
    expect(s.flush()).toEqual(['{"t"']);
  });
});

it("still draws a circuit when the model copies the list of layouts", () => {
  expect(parseEventLine('{"t":"draw","id":"d2","shape":"circuit","layout":"series|parallel","elements":[{"kind":"V","label":"24 V"},{"kind":"R","label":"R2","across":true}]}')).toMatchObject({ layout: "series", elements: [{ kind: "V" }, { across: true }] });
  expect(parseEventLine('{"t":"draw","id":"d2","shape":"circuit","elements":[{"kind":"R","label":"R = 4\\\\ \\\\Omega"}]}')).toMatchObject({ layout: "series", elements: [{ label: "R = 4 Ω" }] });
});

describe("beams", () => {
  it("takes places on a beam in metres", () => {
    const e = parseEventLine('{"t":"draw","id":"d2","shape":"beam","supports":[{"type":"pin","at":0},{"type":"roller","at":6}],"loads":[{"type":"point","at":2,"label":"12 kN"}]}');
    expect(e).toMatchObject({ shape: "beam", supports: [{ at: 0 }, { at: 1 }], loads: [{ at: 1 / 3 }] });
    const over = parseEventLine('{"t":"draw","id":"d2","shape":"beam","span":"8 m","supports":[{"type":"pin","at":0},{"type":"roller","at":"6 m"}],"loads":[{"type":"udl","at":0,"to":4,"label":"3 kN/m"}]}');
    const mixed = parseEventLine('{"t":"draw","id":"d3","shape":"beam","span":"6 m","supports":[{"type":"pin","at":0},{"type":"roller","at":1}],"loads":[{"type":"point","at":2,"label":"12 kN"}]}');
    expect(mixed).toMatchObject({ supports: [{ at: 0 }, { at: 1 }], loads: [{ at: 2 / 6 }] });
    expect(over).toMatchObject({ span: "8 m", supports: [{ at: 0 }, { at: 0.75 }], loads: [{ at: 0, to: 0.5 }] });
    expect(parseEventLine('{"t":"draw","id":"d2","shape":"beam","supports":[{"type":"fixed","at":0}],"loads":[{"type":"point","at":1,"label":"P"}]}')).toMatchObject({ loads: [{ at: 1 }] });
  });
});
