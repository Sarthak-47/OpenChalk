import { describe, expect, it } from "vitest";
import { contradicts, optionWith, shuffled, tidied, leansOnText, withoutLabels } from "./quiz-key";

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
  it("throws away a question that argues with itself", () => {
    const q = { question: "?", options: ["a", "b", "c", "d"], answer: 2, explanations: ["Incorrect. x", "Incorrect. y", "Correct. z", "Incorrect. w"] };
    expect(contradicts(q)).toBe(false);
    // From a real quiz: two options say the same thing.
    expect(contradicts({ ...q, explanations: ["Incorrect. x", "Incorrect. y", "Correct. 1/(N+1)", "Correct. Here N = 1."] })).toBe(true);
    expect(contradicts({ ...q, explanations: ["No.", "No.", "Sum = 0.003, U = 333. This doesn't match the options well. Let's check", "No."] })).toBe(true);
    expect(contradicts({ ...q, options: ["a", "b", "A ", "d"] })).toBe(true);
  });
  it("cuts an explanation off where the model starts muttering", () => {
    const q = { question: "?", options: ["a", "b", "c", "d"], answer: 1, explanations: ["This is only the outer layer of the wall. Wait, let's re-read C13.", "Right.", "Hmm, wait", "It takes a while, as the wait is long."] };
    expect(tidied(q).explanations).toEqual(["This is only the outer layer of the wall.", "Right.", "This does not follow from the material.", "It takes a while, as the wait is long."]);
  });
});

describe("questions that stand on their own", () => {
  it("removes the labels of the prompt", () => {
    expect(withoutLabels("Correct. Passage C1 states: 'the value is larger'.")).toBe("Correct. Your material states: 'the value is larger'.");
    expect(withoutLabels("Using the values from Passage C2 and C3 we get 5 W")).toBe("Using the values from your material we get 5 W");
    expect(withoutLabels("C1 = 10 uF is in the passage of current")).toBe("C1 = 10 uF is in the passage of current");
  });
  it.each(["Calculate the heat rate for the oil cooling example described in the text.", "According to the exam note, what is the penalty?", "How many marks does converting to kelvin earn?"])("leaves out: %s", (q) => expect(leansOnText(q)).toBe(true));
  it.each(["Why is the LMTD larger in counterflow?", "What is the critical radius of insulation for k = 0.055 W/(m K)?", "What does the text mode of a UART send?", "Which marker is used in the assay?"])("keeps: %s", (q) => expect(leansOnText(q)).toBe(false));
});

describe("labels from the prompt", () => {
  it("never reach the student, and a capacitor called C1 stays", () => {
    expect(withoutLabels("This is the core statement found in C2 and C3.")).toBe("This is the core statement found in your material.");
    expect(withoutLabels("It is the standard procedure mentioned in C2, C3, and C14.")).toBe("It is the standard procedure mentioned in your material.");
    expect(withoutLabels("No current flows [C16], so nothing drops.")).toBe("No current flows, so nothing drops.");
    expect(withoutLabels("Derived in [C4]: $R = V/I$.")).toBe("Derived in your material: $R = V/I$.");
    expect(withoutLabels("C1 and C2 are in series, so the charge in C1 equals that in C2.")).toBe("C1 and C2 are in series, so the charge in C1 equals that in C2.");
  });
  it("make a question useless, as does a text nobody can see", () => {
    for (const q of ["In the circuit described in [C16], why is R1 left out?", "According to the notes, which is true?", "According to the historical notes, what drove Helmholtz?", "The text notes that R1 is ignored. Why?"]) expect(leansOnText(q), q).toBe(true);
    for (const q of ["C1 and C2 are in series. What is the total capacitance?", "According to Kirchhoff's law, what holds at a node?", "A note is played at 440 Hz. What is its period?"]) expect(leansOnText(q), q).toBe(false);
  });
});
