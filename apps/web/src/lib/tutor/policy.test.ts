import { describe, expect, it } from "vitest";
import { advance, directive, FRESH, objects, readPlainly, type TutorState } from "./policy";

const open: TutorState = { tries: 0, step: 0, asked: "What is the current?", expected: "3 mA", plan: { goal: "Ohm's law", steps: ["the law", "series circuits"] } };

describe("reading the student", () => {
  it("teaches when asked to teach, instead of asking a question back", () => {
    expect(readPlainly("Teach me: eigenvalues", FRESH)).toBe("teach");
    expect(directive("teach", FRESH, "guided")).toMatch(/do not start with a question/);
  });
  it("tells help, confusion and 'just tell me' apart", () => {
    expect(readPlainly("I'm lost", open)).toBe("confused");
    expect(readPlainly("idk", open)).toBe("confused");
    expect(readPlainly("can I get a hint", open)).toBe("hint");
    expect(readPlainly("Show me the next step.", open)).toBe("next_step");
    expect(readPlainly("just tell me the answer", open)).toBe("show_me");
    expect(readPlainly("show me", open)).toBe("show_me");
    expect(readPlainly("Quiz me on: Ohm's law", FRESH)).toBe("teach");
    expect(readPlainly("ok, go on", open)).toBe("go_on");
    expect(readPlainly("why do we divide?", open)).toBe("question");
  });
  it("leaves real answers to be judged", () => {
    for (const m of ["3 mA", "I = 12/4000 = 0.003", "the current is lost in the resistor so it drops"]) expect(readPlainly(m, open), m).toBeNull();
  });
  it("does not take a message for an answer when nothing was asked", () => {
    expect(readPlainly("The matrix has a zero determinant", FRESH)).toBe("question");
  });
});

describe("the lesson moves on", () => {
  it("goes to the next step when right, and recaps after the last", () => {
    let s = advance(open, "right");
    expect(directive("right", s, "guided")).toContain("series circuits");
    s = advance(s, "right");
    expect(directive("right", s, "guided")).toMatch(/recap/);
  });
  it("gives more help with each wrong try, and the solution on the third", () => {
    let s = open;
    const seen = [1, 2, 3].map(() => ((s = advance(s, "wrong")), directive("wrong", s, "guided")));
    expect(seen[0]).toMatch(/what kind of slip/);
    expect(seen[1]).toMatch(/do the first step/);
    expect(seen[2]).toMatch(/full solution/);
  });
  it("never quizzes in explain mode", () => {
    expect(directive("go_on", open, "explain")).toMatch(/Do not quiz/);
  });
});

describe("a student who argues back", () => {
  it.each(["It is 7.2 V across the 6k before the bulb. How can it be 12 V?", "It increases. But the voltage across the 6k does not stay the same", "are you sure?", "I don't think that is right", "you said it was in series"])("is heard: %s", (m) => expect(objects(m)).toBe(true));
  it.each(["3 mA", "1 kilo ohm", "because the resistance doubles", "go on"])("is not imagined: %s", (m) => expect(objects(m)).toBe(false));
});
