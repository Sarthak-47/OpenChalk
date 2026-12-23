import { describe, expect, it } from "vitest";
import { quoteAppears } from "./rag";

describe("checking a quote against its source", () => {
  it.each([
    ["The root is x = -5 here.", "x = 5"],
    ["The root is x = 5 here.", "x = -5"],
    ["Ohm's law: V = I*R", "V = I/R"],
    ["The sum a + b is zero", "a - b is zero"],
    ["A current of 15 A flows", "5 A flows"],
    ["A current of 1.5 A flows", "15 A flows"],
    ["The gain is 3.5 at most", "gain is 35 at most"],
    ["The current is 5 mA", "current is 5 MA"],
    ["Use I = V/(R1 + R2)", "I = V/R1 + R2"],
    ["The area is x^2 here", "area is x 2 here"],
    ["It is stable when K < 4", "stable when K > 4"],
    ["The supply is -12 V", "supply is 12 V"],
  ])("%s does not say %s", (text, quote) => {
    expect(quoteAppears(text, quote)).toBe(false);
  });

  it.each([
    ["Current is proportional to voltage.", "current is proportional  to Voltage"],
    ["A short-circuit has no resistance", "short circuit has no resistance"],
    ["Plot it on the x-axis first", "on the x axis first"],
    ["Resistance (R) is measured in ohms", "resistance R is measured in ohms"],
    ["For a conductor, $V = IR$ holds", "V = IR holds"],
    ["The drop is $V = I \\cdot R$ across it", "drop is V = I × R across it"],
    ["Power is $\\frac{V^2}{R}$ watts", "Power is (V²)/(R) watts"],
    ["The root is x = −5 here", "x = -5 here"],
    ["It costs 1,200 units", "costs 1200 units"],
    ["The current through $R_1$ is 2 A", "current through R1 is 2 A"],
    ["The **total resistance** adds up", "the total resistance adds"],
    ["- V is the voltage\n- I is the current", "V is the voltage I is the current"],
    ["The resistance of the conductor", "resistance of the conduc"],
    ["Currents entering — by convention — are positive", "entering, by convention, are positive"],
  ])("%s says %s", (text, quote) => {
    expect(quoteAppears(text, quote)).toBe(true);
  });

  it("does not accept a quote too short to mean anything", () => {
    expect(quoteAppears("x = 5", "x")).toBe(false);
  });
});
