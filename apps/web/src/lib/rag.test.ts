import { describe, expect, it } from "vitest";
import { labelChunks, quoteAppears, quoteInPdf, resolveCitation } from "./rag";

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

describe("quotes from a PDF, where maths lies flat", () => {
  it.each([
    ["given by the Stefan-Boltzmann law, 𝐸𝑏 = 𝜎𝑇4. The sun", "Stefan-Boltzmann law, $E_b = \\sigma T^4$"],
    ["coefficient ℎ𝑟 = 𝜀𝜎(𝑇𝑠 + 𝑇𝑠𝑢𝑟)(𝑇𝑠\n2 + 𝑇𝑠𝑢𝑟\n2 ).", "$h_r = \\varepsilon\\sigma(T_s + T_{sur})(T_s^2 + T_{sur}^2)$"],
    ["𝜀 = 1 − exp[ − 𝑁𝑇𝑈(1 + 𝐶𝑟)]\n1 + 𝐶𝑟 . For", "$\\varepsilon = 1 - \\exp[-NTU(1 + C_r)]/(1 + C_r)$"],
    ["occurs at about\n𝑅𝑎 = 109. The", "occurs at about $Ra = 10^9$"],
    ["In counterflow the cold outlet can\nbe hotter than the hot outlet", "For counterflow the cold outlet can be hotter than the hot outlet"],
  ])("%s says %s", (text, quote) => expect(quoteInPdf(text, quote)).toBe(true));

  it.each([
    ["law 𝐸𝑏 = 𝜎𝑇4. The sun", "law $E_b = \\sigma T^3$"],
    ["Ohm's law 𝑉 = 𝐼𝑅 holds", "Ohm's law $V = I/R$ holds"],
    ["the change is 𝑎 − 𝑏 in all", "the change is $a + b$ in all"],
    ["a current of 15 mA flows", "a current of 5 mA flows"],
    ["a current of 15 mA flows", "a current of 15 MA flows"],
  ])("%s does not say %s", (text, quote) => expect(quoteInPdf(text, quote)).toBe(false));

  it("finds a quote in the next passage, or across the border of two", () => {
    const part = (id: string, text: string) => ({ id, source_id: "s", source_name: "notes.txt", locator: id, text });
    const ctx = labelChunks([part("p. 1", "Heat flows from hot to cold. The heat"), part("p. 2", "rate depends on the area. Fins add area.")]);
    expect(resolveCitation(ctx, "C1", "Fins add area")).toMatchObject({ chunkId: "p. 2", locator: "p. 2", verified: true });
    expect(resolveCitation(ctx, "C2", "The heat rate depends on the area")).toMatchObject({ verified: true });
    expect(resolveCitation(ctx, "C1", "Fins remove area")).toMatchObject({ chunkId: "p. 1", verified: false });
  });
});
