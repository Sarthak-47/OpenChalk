import { describe, expect, it } from "vitest";
import { optionWith, shuffled } from "./quiz-key";

describe("quiz answer keys", () => {
  it("finds the option with the calculated value, whatever the unit prefix", () => {
    expect(optionWith(0.002, ["1 mA", "2 mA", "3 mA", "4 mA"])).toBe(1);
    expect(optionWith(6000, ["1.5 kΩ", "6 kΩ", "2 kΩ", "8 kΩ"])).toBe(1);
    expect(optionWith(7, ["1", "2", "3", "4"])).toBeNull();
    expect(optionWith(2, ["2 A", "2 mA", "3", "4"])).toBeNull(); // two could be meant
  });
  it("keeps the key and explanations with their option when mixing", () => {
    const q = { question: "?", options: ["a", "b", "c", "d"], answer: 0, explanations: ["A", "B", "C", "D"] };
    for (let i = 0; i < 20; i++) {
      const s = shuffled(q);
      expect(s.options[s.answer]).toBe("a");
      expect(s.explanations.map((x) => x.toLowerCase())).toEqual(s.options);
    }
  });
});
