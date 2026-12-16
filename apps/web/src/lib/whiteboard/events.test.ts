import { describe, expect, it } from "vitest";
import { parseEventLine } from "./events";

describe("board event stream", () => {
  it("parses a say line", () => {
    expect(parseEventLine('{"t":"say","id":"s1","text":"Ohm\'s law links V, I and R."}')).toMatchObject({ t: "say" });
  });

  it("parses a draw line anchored to a word", () => {
    const e = parseEventLine('{"t":"draw","id":"e1","shape":"math","latex":"V = IR","at":{"say":"s1","word":"law"}}');
    expect(e).toMatchObject({ t: "draw", shape: "math" });
  });

  it("parses an engineering free-body diagram", () => {
    const e = parseEventLine(
      '{"t":"draw","id":"f1","shape":"free_body","body":"block","forces":[{"label":"mg","angle_deg":270},{"label":"N","angle_deg":90}]}',
    );
    expect(e).toMatchObject({ shape: "free_body" });
  });

  it("drops malformed or unknown lines instead of drawing them", () => {
    expect(parseEventLine("not json")).toBeNull();
    expect(parseEventLine('{"t":"draw","id":"x","shape":"hexagon"}')).toBeNull();
    expect(parseEventLine("")).toBeNull();
  });
});
