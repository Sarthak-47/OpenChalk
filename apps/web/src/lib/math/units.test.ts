import { describe, expect, it } from "vitest";
import { asMeant, dialect, quantityLatex } from "./program";
import { evaluateQuantity, fits, oddUnit, parseUnit, showQuantity, UndefinedName, UnitCalculator } from "./units";

/** Lines as a model wrote them, and what they come to. */
function last(lines: string[], unit?: string): string {
  const c = new UnitCalculator();
  let out = "";
  lines.forEach((l, i) => {
    const r = c.run(l, i === lines.length - 1 ? unit : undefined);
    out = r.list ? r.list.map((q) => showQuantity(q)).join(" | ") : showQuantity(r.quantity!, unit);
  });
  return out;
}

describe("a name that is also a unit", () => {
  it.each([
    [["V = 12 V", "R = 4 ohm + 2 ohm", "I = 12 V / R"], "A", "2 A"],
    [["m = 1200 kg", "K = 0.5 * 1200 kg * (25 m/s)^2"], "kJ", "375 kJ"],
    [["V = 50 V", "C = 100 uF", "W = 0.5 * 100 uF * (50 V)^2"], "J", "0.125 J"],
    [["m = 500 kg", "g = 9.81 m/s^2", "h = 20 m", "W = m * g * h", "P = W / 25 s"], "W", "3924 W"],
    [["R = 46 ohm", "V = 230 V", "P = (230 V)^2 / 46 ohm"], "W", "1150 W"],
    [["s = 5 m", "a = 9.81 m/s^2", "v = sqrt(2*a*s)"], "m/s", "9.9045 m/s"],
    [["A = 4 m^2", "s = 20 kN/A"], "kPa", "5 kPa"],
    [["m = 3 kg", "T = 50 N*m"], "N m", "50 N·m"],
    [["N = 300 rpm", "P = 20 kW", "w = 2 * pi * N / 60", "T = P / w", "tau = 40 MPa", "d = (16 * T / (pi * tau))^(1/3)"], "mm", "43.278 mm"],
  ])("%j", (lines, unit, want) => expect(last(lines, unit)).toBe(want));

  it("never takes an undefined name for a unit", () => {
    expect(() => last(["N = m * g"])).toThrow(UndefinedName);
    expect(() => last(["A = pi * r^2"])).toThrow(/r is not defined/);
  });
});

describe("compound units and habits", () => {
  it.each([
    [["Q = 2 kg * 4186 J/kg K * (80 degC - 20 degC)"], "kJ", "502.32 kJ"],
    [["R = 1 / (10 W/m^2 K) + 0.05 m / (0.04 W/m K)"], "m^2 K/W", "1.35 m^2·K/W"],
    [["dT = 25 degC - (-5 degC)"], "K", "30 K"],
    [["D = 100 mm / 1000"], "mm", "100 mm"],
    [["I = 415 V / sqrt(20^2 + 15^2) ohm"], "A", "16.6 A"],
    [["T = (20 * 10^3) / 4"], undefined, "5000"],
    [["q = 5 * 10^-3 m^3/s"], "L/s", "5 L/s"],
    [["s = 20 m/s * 4 s - 0.5 * 5 m/s^2 * (4 s)**2"], "m", "40 m"],
    [["t = 10 ns + 0.2 * 100 ns"], undefined, "30 ns"],
    [["R1 = 5 ohm", "R2 = 20 ohm", "[20 V * R2 / (R1 + R2), R1*R2/(R1+R2)]"], undefined, "16 V | 4 Ω"],
    [["w = 1/2 * 4 kg * (3 m/s)^2"], undefined, "18 J"],
  ])("%j", (lines, unit, want) => expect(last(lines, unit)).toBe(want));

  it("tells when a result cannot be in the unit asked for", () => {
    expect(fits(evaluateQuantity("12 V / (6 ohm)"), "V")).toBe(false);
    expect(fits(evaluateQuantity("12 V / (6 ohm)"), "mA")).toBe(true);
    expect(fits(evaluateQuantity("12"), "years ago")).toBeNull();
    expect(() => evaluateQuantity("5 N + 3 V")).toThrow();
  });
  it("reads the ways people write a unit", () => {
    expect(["kN·m", "kN-m", "\\text{kN m}", "kN*m"].map((u) => parseUnit(u)?.factor)).toEqual([1000, 1000, 1000, 1000]);
    expect(parseUnit("J/kg K")?.label).toBe("J/(kg·K)");
  });
});

describe("what a letter means depends on the problem", () => {
  it("C is a temperature in one and a charge in another", () => {
    expect(dialect("Water is heated from 20 °C")("dT = 80 C - 20 C")).toBe("dT = 80 degC - 20 degC");
    expect(dialect("Water is heated from 20 °C")("c = 4186 J/kg C")).toBe("c = 4186 J/kg K");
    expect(dialect("Water is heated from 20 °C")("T = 25 + 273.15")).toBe("T = 25 degC");
    expect(dialect("A charge of 3 C")("q = 3 C")).toBe("q = 3 C");
    expect(dialect("Find the pH of a 0.10 M acid")("c = 0.10 M")).toBe("c = 0.10");
    expect(dialect("El coeficiente es 0,25")("mu = 0,25")).toBe("mu = 0.25");
  });
});

it("writes units so that KaTeX can show them", () => {
  expect(quantityLatex("17.903 W/(m^2·K)")).toBe("17.903\\ \\mathrm{W/(m^2\\cdot K)}");
  expect(quantityLatex("1.5e+8 Pa")).toBe("1.5 \\times 10^{8}\\ \\mathrm{Pa}");
  expect(quantityLatex("16534 (kg^2 m^4) / (s^6 A^2)")).toBe("16534\\ \\mathrm{(kg^2\\cdot m^4)/(s^6\\cdot A^2)}");
  expect(quantityLatex("3 m^(-1)")).toBe("3\\ \\mathrm{m^{-1}}");
  expect(quantityLatex("2")).toBe("2");
});

describe("lines as they were meant", () => {
  const beam = "A beam of span L = 6 m carries w = 10 kN/m.";
  it.each([
    ["M = (10 kN/m * 6 m ^ 2) / 8", beam, "M = (10 kN/m * (6 m)^2) / 8"],
    ["M = 10 kN/m * 6 m^2 / 8", beam, "M = 10 kN/m * (6 m)^2 / 8"],
    ["q = 5 W/m^2 * 6 m^2", "A wall of 6 m^2 loses 5 W/m^2", "q = 5 W/m^2 * 6 m^2"],
    ["Q = 3 W * 6 m^2", "A window of 6 square metres, 6 m²", "Q = 3 W * 6 m^2"],
    ["omega = 2 * pi * 300 / 60 rad/s", "300 rpm", "omega = (2 * pi * 300 / 60) rad/s"],
    ["v = 20 m / 4 s", "", "v = 20 m / 4 s"],
    ["M = 0.36 * 25 MPa * 300 mm * x_u * (500 mm - 0.42 * x_u) / 10^6", "b = 300 mm", "M = 0.36 * 25 MPa * 300 mm * x_u * (500 mm - 0.42 * x_u)"],
    ["n = 5000 J / 1000", "in 1000 cycles", "n = 5000 J / 1000"],
    ["[C1, C2] = solve([a, b], [x, y])", "", "C1, C2 = solve([a, b], [x, y])"],
    ["r = [1, 2]", "", "r = [1, 2]"],
    ["phi = arctan((XL - XC) / R)", "", "phi = atan((XL - XC) / R)"],
    ["t = tan^-1(3 / 4) + np.arccos(0.5)", "", "t = atan(3 / 4) + acos(0.5)"],
    ["w = 2 * PI * f", "", "w = 2 * pi * f"],
    ["PI = 0.5", "", "PI = 0.5"],
    ["n = math.comb(5, 2) * Abs(-3)", "", "n = binomial(5, 2) * abs(-3)"],
    ["F = 5 N * sin(radians(30))", "", "F = 5 N * sin((30 * pi / 180))"],
    ["F = 5 N * sin(radians(30 deg))", "", "F = 5 N * sin((30 * pi / 180))"],
  ])("%s", (line, problem, meant) => expect(asMeant(line, problem)).toBe(meant));

  it("does not take a missing area for amperes", async () => {
    const calc = new UnitCalculator(["A"]);
    expect(() => calc.run("sigma = 20 kN / A")).toThrow(/A is not defined/);
    expect(oddUnit(new UnitCalculator().run("sigma = 20 kN / A").quantity!)).toBe(true);
    expect(oddUnit(new UnitCalculator().run("h = 5 W/(m^2 K)").quantity!)).toBe(false);
  });
});
