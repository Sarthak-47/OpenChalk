import { describe, expect, it, vi } from "vitest";
import { askedNames, assumedValues, wrongKind, measured, neverGiven, notGiven, valueLines, fixedNames, strayNames, typeset, wantsSeveral, answerNames, checkFinalAnswer, confirmed, givenLine, isLiteral, linesOf, nice, oncePercent, redactAnswers, solveProblem, type Solution, typedNumbers, undefinedNames, deniedBy, alongTable, sameLine, statedIn, unitTold } from "./solve";
import { Program } from "./math/program";
import { showQuantity, UnitCalculator } from "./math/units";

describe("find-my-mistake never gives the answer away", () => {
  it("removes the verified values from issues and hints", () => {
    const sol = { answer: "2 mA", steps: [{ result: "6 kohm" }] } as unknown as Solution;
    const r = redactAnswers(
      { lines: [{ line: "I = 12/6k = 0.5 mA", ok: false, issue: "12 V divided by 6000 ohms equals 0.002 A (2 mA), not 0.5 mA" }], firstError: 0, hint: "The answer is 2 mA" },
      sol,
    );
    expect(r.lines[0].issue).not.toContain("2 mA");
    expect(r.hint).not.toContain("2 mA");
  });
});

describe("checking against the calculator", () => {
  it("keeps a matrix written over several lines together", () => {
    expect(linesOf("A = [[1,2],\n[3,4]]; det(A) # done")).toEqual(["A = [[1,2], [3,4]]", "det(A)"]);
  });
  it("does not accept the model's own number as a calculation", () => {
    for (const x of ["[0, 0.8]", "3.5", "b = [1, 2]"]) expect(isLiteral(x), x).toBe(true);
    for (const x of ["[b0, b1]", "12/4", "I", "5 - 3", "inv([[1,2],[3,4]])"]) expect(isLiteral(x), x).toBe(false);
  });
  it("spots names that no step defined", () => {
    const def = new Set(["A"]);
    expect(undefinedNames("lams = eigenvals(A)", def, new Set())).toEqual([]);
    expect(undefinedNames("numerator / denominator", def, new Set())).toEqual(["numerator", "denominator"]);
    expect(undefinedNames("diff(x^2, x)", def, new Set())).toEqual([]);
    expect(undefinedNames("(p - y) * x", new Set(["p", "x"]), new Set(["y"]))).toEqual(["y"]);
  });
  it("keeps units and names from step to step", () => {
    const c = new UnitCalculator();
    expect(showQuantity(c.run("I = 12 V / (2 kohm + 4 kohm)", "mA").quantity!, "mA")).toBe("2 mA");
    expect(showQuantity(c.run("P = I^2 * 4 kohm", "mW").quantity!, "mW")).toBe("16 mW");
  });
  it("marks answers with several values", async () => {
    const sol = { answer: "", answerValues: [5, 2], steps: [] } as unknown as Solution;
    expect((await checkFinalAnswer(sol, "2 and 5")).ok).toBe(true);
    expect((await checkFinalAnswer(sol, "5, 3")).ok).toBe(false);
    expect((await checkFinalAnswer(sol, "5")).ok).toBe(false);
  });
});

describe("names in the final answer", () => {
  it("shows calculator names as maths", () => {
    expect(["lam1", "x_bar", "A_inv", "b_0", "w_3", "grad_w1", "I", "\\lambda_1"].map(nice)).toEqual(["\\lambda_{1}", "\\bar{x}", "A^{-1}", "b_{0}", "w_{3}", "\\text{grad}_{w1}", "I", "\\lambda_1"]);
  });
  it("never puts one quantity's name on another", () => {
    const defined = new Set(["x_bar", "E", "lower", "upper"]);
    expect(answerNames(["x_bar", "E"], "[x_bar - E, x_bar + E]", defined)).toEqual([]);
    expect(answerNames(["x_bar", "E"], "[lower, upper]", defined)).toEqual(["\\text{lower}", "\\text{upper}"]);
    expect(answerNames(["b_0", "b_1"], "lstsq(X, y)", defined)).toEqual(["b_{0}", "b_{1}"]);
  });
  it("reads the values of the problem", () => {
    expect(givenLine("$w_0$", "0")).toBe("w_0 = 0");
    expect(givenLine("\\eta", "0.1")).toBe("eta = 0.1");
    expect(givenLine("V", "12 V")).toBe("V = 12 V");
    expect(givenLine("P", "[0.5, 0.5]")).toBe("P = [0.5, 0.5]");
    expect(givenLine("f(x)", "x^2")).toBe("f(x) = x^2");
    expect(givenLine("f(x)", "the loss function")).toBeNull();
    expect(givenLine("b", "(1, 2, 3)")).toBe("b = [1, 2, 3]");
  });
  it("knows which letters the question fixes and when it wants several values", () => {
    expect(fixedNames("Find the Jacobian of u = x^2, v = 2xy at (x,y) = (1,2).")).toEqual(["x", "y"]);
    expect(fixedNames("find dL/dw and dL/db at w = 0, b = 0.")).toEqual(["w", "b"]);
    expect(fixedNames("Maximise f(x,y) = x*y subject to x + 2y = 8")).toEqual([]);
    expect(wantsSeveral("find the minimising w and the minimum value.")).toBe(true);
    expect(wantsSeveral("Find the writes per second, reads per second and total storage.")).toBe(true);
    expect(wantsSeveral("Find the current, given 3 V and 4 ohm.")).toBe(false);
    expect(wantsSeveral("Find the time, in seconds, that it takes.")).toBe(false);
    expect(wantsSeveral("Find the angle between the wall and the floor.")).toBe(false);
    expect(wantsSeveral("Find the current. The source and the load share a ground.")).toBe(false);
  });
  it("uses the names of the question for one list of values", () => {
    const beta = ["\\beta_{1}", "\\beta_{2}"];
    expect(askedNames("Fit y = b0 + b1 x. Find b0 and b1.", beta)).toEqual(["b_{0}", "b_{1}"]);
    expect(askedNames("Find the slope and the intercept.", beta)).toEqual(beta);
    expect(askedNames("Find a and b.", ["m", "c"])).toEqual(["m", "c"]);
  });
  it("notices letters nothing defines", () => {
    expect(strayNames("f + x", "Taylor polynomial of ln(1+x) around 0")).toEqual(["f"]);
    expect(strayNames("x**2*exp(-lam*x)", "with rate lambda, at x = 2")).toEqual([]);
  });
});

describe("list items in an answer", () => {
  it("counts from one, as people do", () => {
    expect(answerNames(["x"], "[lam[0], lam[1], ratio]", new Set(["lam", "ratio"]))).toEqual(["\\lambda_{1}", "\\lambda_{2}", "\\text{ratio}"]);
  });
});

describe("numbers the model worked out itself", () => {
  const problem = "Fit a line to (1,2), (2,3), (3,5), (4,6) at 95% confidence";
  it("spots them, and lets data, counts and known constants through", () => {
    expect(typedNumbers("b = [16, 35]", problem)).toEqual([16, 35]);
    expect(typedNumbers("p = 0.3775", problem)).toEqual([0.3775]);
    for (const line of ["X = [[1,1],[1,2],[1,3],[1,4]]", "n = 8", "z = 1.96", "a = 0.05", "b = transpose(X) @ y", "y = [2, 3, 5, 6]"]) expect(typedNumbers(line, problem), line).toEqual([]);
  });
});

describe("linesOf", () => {
  it("splits assignments written with a comma, but nothing else", () => {
    expect(linesOf("a = m / (1 - 0.9), b = f(x, y)")).toEqual(["a = m / (1 - 0.9)", "b = f(x, y)"]);
    expect(linesOf("x, y = solve([x - 1, y - 2], [x, y])")).toHaveLength(1);
  });
});

it("asks the model only once when the maths engine is off", async () => {
  const answer = {
    problem: "Find 2 + 3.", givens: [], find: "the sum", concept: "Addition",
    steps: [{ title: "Add", explain: "Add the two.", compute: "s = 2 + 3" }],
    final: { names: ["s"], compute: "s", check: "3 + 2" },
  };
  let asked = 0;
  vi.stubGlobal("fetch", async (url: string | URL) => {
    if (!String(url).includes("model.test")) throw new TypeError("nothing is listening");
    asked++;
    const line = `data: ${JSON.stringify({ choices: [{ delta: { content: JSON.stringify(answer) } }] })}\n\ndata: [DONE]\n\n`;
    return new Response(line, { headers: { "content-type": "text/event-stream" } });
  });
  try {
    const s = await solveProblem({ provider: "lmstudio", model: "m", baseUrl: "http://model.test/v1" }, "Find 2 + 3.");
    expect(s.answer).toContain("5");
    expect(s.verified).toBe(false);
    expect(s.issues?.join()).toContain("engine is not running");
    expect(asked).toBe(1);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("writes Greek names and indexed names as maths, in answers and in sentences", () => {
  expect([nice("pi_0"), nice("psi1"), nice("PSI"), nice("Omega")]).toEqual(["\\pi_{0}", "\\psi_{1}", "\\text{PSI}", "\\Omega"]);
  expect(typeset("0.9*pi_0 + 0.5*pi_1 = pi_0, with X^T X")).toBe("0.9*$\\pi_{0}$ + 0.5*$\\pi_{1}$ = $\\pi_{0}$, with $X^{T}$ X");
  expect(typeset("the final_val of $x_1$")).toBe("the final_val of $x_1$");
  expect(typeset("read_a file, x_1^2")).toBe("read_a file, x_1^2");
});

describe("a second calculation confirms what it worked out", () => {
  it("one value of three is not all three", () => {
    const mine = { numbers: [20, 4, 25] };
    expect(confirmed(mine, { numbers: [4] })).toEqual([1]);
    expect(confirmed(mine, { numbers: [20, 4, 25] })).toEqual([0, 1, 2]);
    expect(confirmed({ numbers: [0.002, 12], shown: [2, 12] }, { numbers: [2, 12] })).toEqual([0, 1]);
  });
});

describe("a percentage is multiplied by a hundred once", () => {
  const run = (lines: string[], unit: string, asked = "Find the efficiency") => {
    const parts = [{ lines, unit }];
    oncePercent(parts, asked);
    return parts[0].lines;
  };
  it("undoes the hundred that the unit already stands for", () => {
    expect(run(["eta = (P_out * 1000) / P_in * 100"], "%")).toEqual(["eta = ((P_out * 1000) / P_in * 100) / 100"]);
    expect(run(["eta = (P_out / P_in) * 100"], "%", "An iron loss of 100 W. Find the efficiency.")).toEqual(["eta = ((P_out / P_in) * 100) / 100"]);
    expect(run(["eta = 100 * a / b", "[I, eta]"], "A, %")).toEqual(["eta = (100 * a / b) / 100", "[I, eta]"]);
  });
  it("leaves shares, other units and a hundred from the problem alone", () => {
    expect(run(["eta = a / b"], "%")).toEqual(["eta = a / b"]);
    expect(run(["P = V * 100"], "W")).toEqual(["P = V * 100"]);
    expect(run(["eta = a / b * 100"], "%", "100 parts go in")).toEqual(["eta = a / b * 100"]);
  });
});

describe("what the problem does not say", () => {
  const given = (symbol: string, value: string, meaning = "") => ({ symbol, value, meaning });
  it("names a value that was made up", () => {
    const p = "A 10 mH inductor is connected across a 230 V AC supply. Find the current.";
    expect(assumedValues([given("L", "10 mH"), given("V", "230 V"), given("f", "50 Hz", "Frequency")], p)).toEqual(["Frequency: f = 50 Hz"]);
  });
  it("knows the same value in another unit, and constants", () => {
    const p = "A car going 72 km/h stops in 50 m. The tank holds 1,500 L at 25 °C. El coeficiente es 0,25 m.";
    expect(assumedValues([given("u", "20 m/s"), given("s", "0.05 km"), given("V", "1.5 m^3"), given("T", "298 K"), given("mu", "0.25 m"), given("g", "9.81 m/s^2"), given("n", "2"), given("v", "0 m/s")], p)).toEqual([]);
  });
  it("finds letters without a value", () => {
    expect(notGiven([given("F", "20 kN"), given("A", "unknown"), given("x", "?")], ["sigma = F / A", "x = 3"], "20 kN")).toEqual(["A"]);
  });
  it("finds an area that the model never listed", () => {
    const rod = "A steel rod is pulled by an axial force of 20 kN. Find the stress in the rod.";
    expect(notGiven([given("F", "20 kN")], ["sigma = F / A"], rod)).toEqual(["A"]);
    expect(notGiven([], ["sigma = 20 kN / A"], rod)).toEqual(["A"]);
  });
  it.each([
    [["R = 12 V / A"], "A 12 V battery drives 2 A."],
    [["A = 200 mm^2", "sigma = F / A"], "A bar of 200 mm^2"],
    [["E = 5 N/C", "k = 9 N/A"], "a force"],
    [["mu0 = 1.257e-6 T * m / A"], "a wire"],
    [["Q = 20 kJ / (5 kg * 3 K)"], "heat"],
  ])("leaves units alone in %j", (lines, problem) => expect(notGiven([], lines, problem)).toEqual([]));
  it("sees a value that only the working mentions", () => {
    const p = "A 10 mH inductor is connected across a 230 V AC supply. Find the current.";
    expect(assumedValues(valueLines(["f = 50 Hz", "omega = 2 * pi * f", "P = 20 * 1000 W", "g = 9.81 m/s^2", "L = 10 mH", "c = 4186 J/(kg K)"]), p)).toEqual(["f = 50 Hz"]);
    expect(assumedValues(valueLines(["omega = 2 * pi * 50 Hz"]), p)).toEqual(["f = 50 Hz"]);
    expect(assumedValues(valueLines(["omega = 2 * pi * 50 Hz"]), "A 230 V, 50 Hz supply")).toEqual([]);
  });
});

describe("which problems are for the calculator", () => {
  it.each([
    ["A balanced delta-connected load of 20 + j15 ohm per phase is supplied from a 415 V, three-phase supply. Find the line current.", true],
    ["Air at 100 kPa and 300 K occupying 0.1 m^3 is compressed to 0.02 m^3.", true],
    ["Four processes arrive at times 0, 1, 2 and 3 with CPU bursts of 6, 3, 8 and 2 ms.", false],
    ["Explain why a 230 V, 50 Hz motor runs hot.", false],
    ["Table Employees(id, name, dept, salary) has the rows (1,Asha,IT,60000).", false],
    ["Solve the 0/1 knapsack problem: capacity 9, weights 2, 3, 4, 5 and values 3, 4, 5, 8.", false],
  ])("%s", (problem, yes) => expect(measured(problem)).toBe(yes));
});

describe("values that nothing gives", () => {
  const motor = "A 230 V DC shunt motor has an armature resistance of 0.5 ohm and draws an armature current of 40 A.";
  it("does not take the V of 230 V for a letter of the problem", () => {
    expect(strayNames("40*V - 800", motor)).toEqual(["V"]);
    expect(strayNames("20000/A", "A steel rod is pulled by a force of 20 kN.")).toEqual(["A"]);
    expect(strayNames("2*A + B", "Given matrices A and B, find 2 A + B.")).toEqual([]);
    expect(strayNames("w*L^2/8", "A beam of span L carries w per metre, 3 m wide.")).toEqual([]);
  });
  it("wants watts for a power and pascals for a stress", () => {
    const u = (s: string) => showUnit[s];
    const showUnit: Record<string, string> = { W: "(kg m^2) / s^3", Wm: "(kg m^3) / s^3", V: "(kg m^2) / (s^3 A)" };
    expect(wrongKind("A wall of area 10 m^2. Find the rate of heat flow.", [u("Wm")])).toMatch(/power/);
    expect(wrongKind("Find the back emf and the mechanical power developed.", [u("V"), u("W")])).toBeNull();
    expect(wrongKind("Find the power factor.", [""])).toBeNull();
    expect(wrongKind("Find the heat loss rate per metre.", [u("Wm")])).toBeNull();
    expect(wrongKind("A generator runs at 1800 rpm. Find the frequency of the generated voltage.", ["s^-1"])).toBeNull();
    expect(wrongKind("Find the speed of the gear.", ["s^-1"])).toBeNull();
    expect(wrongKind("A 1 Gbps link has an RTT of 30 ms and packets of 1500 bytes. How many packets must the window hold?", ["b"])).toMatch(/bits cancel/);
    expect(wrongKind("How many bits are in flight?", ["b"])).toBeNull();
    expect(wrongKind("How many packets fit?", [""])).toBeNull();
    expect(wrongKind("A force of 3 N acts. Find the work done.", [u("Wm")])).toBeNull();
  });
  it("names the pump head, and not the voltage that is there under another name", () => {
    const step = (compute: string) => ({ title: "", explain: "", compute, check: null });
    const given = (symbol: string, value: string) => ({ symbol, value, meaning: "" });
    expect(neverGiven({ givens: [given("Q", "30 L/s")], steps: [step("P = 1000 * 9.81 * H * Q")], answerExpr: "9810*H*Q" }, "A pump delivers 30 L/s of water. Find the power needed.")).toEqual(["H"]);
    expect(neverGiven({ givens: [given("V_t", "230 V")], steps: [step("E_b = V - 20")], answerExpr: "40*V - 800" }, motor)).toEqual([]);
    expect(neverGiven({ givens: [given("T", "300 N m")], steps: [step("P = T * omega"), step("omega = ?")], answerExpr: "300*omega" }, "A shaft transmits a torque of 300 N m. Find the power it transmits.")).toEqual(["omega"]);
    expect(neverGiven({ givens: [], steps: [], answerExpr: "x*y" }, "Find d/dz of x y z at 3")).toEqual([]);
  });
});

it("does not round a count", () => {
  expect(showQuantity({ value: 1048576, unit: "" })).toBe("1048576");
  expect(showQuantity({ value: 0.123456789, unit: "" })).toBe("0.12346");
});

describe("a unit is converted once", () => {
  const last = async (lines: string[], problem: string, unit?: string) => {
    const p = await Program.start(lines, problem, [unit]);
    return lines.map((l, i) => p.next(l, i === lines.length - 1 ? unit : undefined, () => [])).at(-1)!;
  };
  it("leaves out the 1000 that the unit already holds", async () => {
    const spring = "A spring of stiffness 12 N/mm carries a mass of 5 kg. Find the natural frequency in Hz.";
    const r = await last(["k = 12 N/mm", "m = 5 kg", "k_Nm = k * 1000", "omega = sqrt(k_Nm / m)", "f = omega / (2 * pi)"], spring, "Hz");
    expect(r.value?.text).toBe("7.797 Hz");
    expect((await last(["T = 1.5 kN m", "d = 60 mm", "tau = 16 * T / (pi * d^3)", "s = tau / 1e6"], "A 60 mm shaft carries 1.5 kN m.", "MPa")).value?.text).toBe("35.368 MPa");
    expect((await last(["h1 = 3000 kJ/kg", "h2 = 2700 kJ/kg", "dh = h1 - h2", "v = sqrt(2 * dh * 1000)"], "Steam enters a nozzle with 3000 kJ/kg and leaves with 2700 kJ/kg.", "m/s")).value?.text).toBe("774.6 m/s");
    expect((await last(["n = 0.4 mol/L * (250 mL / 1000)"], "250 mL of a 0.4 mol/L solution", "mol")).value?.text).toBe("0.1 mol");
    expect((await last(["P = 2 kW", "t = 3 h", "E = (P * t) / 3600"], "A 2 kW heater runs for 3 h.", "kWh")).value?.text).toBe("6 kWh");
  });
  it("keeps a 1000 that belongs to the problem, to water or to a plain number", async () => {
    expect((await last(["m = 5 kg", "M = m * 1000"], "1000 parts of 5 kg each", "kg")).value?.numbers).toEqual([5000]);
    expect((await last(["Q = 2 m^3", "x = Q * 1000"], "A tank holds 2 m^3 of water.")).value?.numbers).toEqual([2000]);
    expect((await last(["E = 200 * 1000 N/mm^2"], "E = 200 kN/mm^2", "GPa")).value?.text).toBe("200 GPa");
    expect((await last(["V = 0.5 m^3", "m = V * 1000"], "A 0.5 m^3 block")).value?.numbers).toEqual([500]);
    expect((await last(["I = 12 V / 1000"], "12 V across 1 kohm")).value?.numbers).toEqual([0.012]);
    expect((await last(["n = 2^20", "x = 4 kB"], "4 kB")).value).not.toBeNull();
    expect((await last(["V = 3 V", "n = 7", "x = n * 1000"], "A 3 V cell")).value?.numbers).toEqual([7000]);
    expect((await last(["a = 2 m", "x = a + 3 m * 1000"], "a 2 m rod")).value?.numbers).toEqual([3002]);
  });
  it("shows a difference of temperatures in kelvin, and a temperature in °C", async () => {
    const lines = ["dT1 = 100 degC - 40 degC", "dT2 = 60 degC - 20 degC", "LMTD = (dT1 - dT2) / ln(dT1 / dT2)"];
    expect((await last(lines, "Oil from 100 °C to 60 °C, water from 20 °C to 40 °C.", "degC")).value?.text).toBe("49.326 K");
    expect((await last(["T2 = 293.15 K * 8^(0.4 / 1.4)"], "Air at 20 °C is compressed.", "degC")).value).toMatchObject({ text: "257.88 °C", latex: "257.88\\ \\mathrm{^\\circ{C}}" });
    expect((await last(["T = 77 K"], "Liquid nitrogen at 1 bar", "degC")).value?.text).toBe("-196.15 °C");
  });
  it("reads a rate in bits per second", async () => {
    const r = await last(["B = 4000 Hz", "C = B * log2(1 + 1000)"], "A channel of 4 kHz has a signal to noise ratio of 30 dB.", "bits/s");
    expect(r.problem).toBeUndefined();
    expect(r.value?.text).toBe("39869 bits/s");
  });
});

describe("a time without its unit", () => {
  const ticked = (answer: string) => unitTold({ answer, verified: true, givens: [], steps: [] } as unknown as Solution).verified;
  it("does not get the tick", () => {
    expect(ticked("$\\text{avail} = 0.9989,\\; \\text{downtime} = 34686$")).toBe(false);
    expect(ticked("$\\text{downtime} = 9.63\\ \\mathrm{h}$")).toBe(true);
    expect(ticked("$\\text{sometimes} = 3$")).toBe(true);
    expect(ticked("$I = 3\\ \\mathrm{A}$")).toBe(true);
    expect(ticked("time constant: $0.5$")).toBe(true);
    expect(ticked("$\\text{time} = \\frac{x}{2}$")).toBe(true);
  });
  it("gets it from the calculation", () => {
    const told = (answer: string, compute: string) => unitTold({ answer, verified: true, givens: [], steps: [{ title: "", explain: "", compute, check: null }] } as unknown as Solution);
    expect(told("$\\text{avail} = 0.9989,\\; \\text{downtime} = 34686$", "downtime = (1 - avail) * 365 * 24 * 3600")).toMatchObject({ verified: true, answer: "$\\text{avail} = 0.9989,\\; \\text{downtime} = 34686\\ \\mathrm{s}$" });
    expect(told("Overall availability: $0.9989$\n\nDowntime per year: $\\frac{802927}{2000000} \\approx 0.401463$", "d = (1 - a) * 365").answer).toContain("0.401463\\ \\mathrm{\\text{days}}$");
    expect(told("downtime: $9.6$", "d = (1 - a) * 8760").answer).toBe("downtime: $9.6\\ \\mathrm{h}$");
    expect(told("downtime: $9.6$", "d = (1 - a) * 365 * 24 * 60 / 60").verified).toBe(false);
    expect(told("delay: $12$", "d = 3 * 4").verified).toBe(false);
  });
});

describe("a working followed along the table of page faults", () => {
  const row = (page: number, what: string) => `| ${page} | 0 | 0 | 0 | ${what} |`;
  const steps = [{ title: "", explain: [row(7, "**fault**, 1 fault so far"), row(0, "**fault**, 2 faults so far"), row(1, "**fault**, 3 faults so far"), row(2, "**fault**, 2 replaces 7, 4 faults so far"), row(0, "hit"), row(3, "**fault**, 3 replaces 1, 5 faults so far"), row(0, "hit"), row(3, "hit")].join("\n") }] as Solution["steps"];
  const right = ["7,0,1 are 3 faults", "2 replaces 7, 4 faults", "0 is a hit", "3 replaces 1, 5 faults", "0 and 3 are hits, so 5 faults"];
  it("passes every right line, also with the hits left out", () => {
    expect(alongTable(right, { steps })).toEqual([true, true, true, true, true]);
    expect(alongTable([right[0], right[1], right[3]], { steps })).toEqual([true, true, true]);
  });
  it("finds a wrong count, page or hit where it is, and then says no more", () => {
    expect(alongTable([...right.slice(0, 4), "0 and 3 are hits, so 6 faults"], { steps })).toEqual([true, true, true, true, false]);
    expect(alongTable([right[0], "2 replaces 0, 4 faults", right[2]], { steps })).toEqual([true, false, undefined]);
    expect(alongTable([right[0], right[1], "0 is a fault"], { steps })).toEqual([true, true, false]);
  });
  it("says nothing about words it does not know", () => {
    expect(alongTable(["First fill the frames", right[1]], { steps })).toEqual([undefined, undefined]);
    expect(alongTable(["2 replaces 7"], { steps: [] })).toEqual([undefined]);
  });
});

describe("the line that was judged", () => {
  it("is the one the student wrote", () => {
    expect(sameLine("H(weak) = 0.811", "$H(\\text{weak}) = 0.811$")).toBe(true);
    expect(sameLine("0 replaces 4, 9 faults", "7,0,1 are 3 faults")).toBe(false);
    expect(sameLine("3 and 2 are hits, so 9 faults", "2 replaces 7, 4 faults")).toBe(false);
    expect(sameLine("0 replaces 4, 9 faults", "2 replaces 3, 7 faults")).toBe(false);
  });
});

describe("a line that the reference has word for word", () => {
  const steps = [{ title: "", explain: "| 2 | 2 | 0 | 1 | **fault**, 2 replaces 7, 4 faults so far |\n| 4 | 4 | 0 | 3 | **fault**, 4 replaces 2, 6 faults so far |", check: null }];
  it("is right", () => {
    expect(statedIn("2 replaces 7, 4 faults", { steps })).toBe(true);
    expect(statedIn("4 replaces 3, 6 faults", { steps })).toBe(false);
    expect(statedIn("2 replaces 7, 6 faults", { steps })).toBe(false);
    expect(statedIn("4 faults", { steps })).toBe(true);
    expect(statedIn("ok", { steps })).toBe(false);
    expect(deniedBy("4 replaces 3, 6 faults", { steps })).toBe(true);
    expect(deniedBy("4 replaces 2, 6 faults", { steps })).toBe(false);
    expect(deniedBy("x replaces y", { steps })).toBe(false);
  });
});
