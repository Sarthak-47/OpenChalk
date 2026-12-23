import { describe, expect, it } from "vitest";
import { speakable } from "./speakable";

describe("maths said out loud", () => {
  const cases: [string, string][] = [
    ["So $V = I R$.", "So V equals I R."],
    ["The area is x^2.", "The area is x squared."],
    ["We get 3 mA through 4 kΩ.", "We get 3 milliamps through 4 kilo-ohms."],
    ["\\frac{dy}{dx} is the slope", "dy over dx is the slope"],
    ["λ = 5", "lambda equals 5"],
    ["Take $\\sigma(z)$ at w_1", "Take sigma (z) at w 1"],
    ["A^{-1} b and A^T b", "A inverse b and A transpose b"],
    ["the answer is -6", "the answer is minus 6"],
    ["about 95% of them", "about 95 percent of them"],
  ];
  it.each(cases)("%s", (a, b) => expect(speakable(a)).toBe(b));
  it("leaves plain speech alone", () => {
    const s = "Well-known idea, isn't it? Let's try step-by-step (slowly).";
    expect(speakable(s)).toBe(s);
  });
});
