import { round, type Drill } from "./types";

const course = "Electrical circuits";
type Numbers = [number, string][];

const thevenin: Drill = {
  id: "thevenin",
  course,
  title: "Dividers and Thevenin",
  about: "Voltage under load, and the largest power",
  make(luck, level) {
    const V = luck.pick([5, 9, 10, 12, 15, 20, 24]), r1 = luck.int(1, 12), r2 = luck.int(1, 12), load = luck.int(1, 15), th = (V * r2) / (r1 + r2), rt = (r1 * r2) / (r1 + r2), vl = (th * load) / (rt + load), most = th ** 2 / (4 * rt); // kΩ, V, mA, mW
    return {
      question: `A source of **${V} V** feeds two resistors in series, **R₁ = ${r1} kΩ** and then **R₂ = ${r2} kΩ** to ground.${level === 1 ? "" : ` A load of **${load} kΩ** is connected across R₂.`}`,
      asks: [
        { label: level === 1 ? "Voltage across R₂" : "Thevenin voltage seen by the load", kind: "number", answer: th, decimals: 2, unit: "V", slips: [[V - th, "That is the voltage across R₁."]] },
        ...(level === 1 ? [{ label: "Current", kind: "number" as const, answer: V / (r1 + r2), decimals: 3, unit: "mA", slips: [[V / r2, "The current goes through both resistors."]] as Numbers }] : [{ label: "Thevenin resistance", kind: "number" as const, answer: rt, decimals: 2, unit: "kΩ", slips: [[r1 + r2, "With the source replaced by a wire, the two are in parallel as seen from the load."]] as Numbers }, { label: "Voltage across the load", kind: "number" as const, answer: vl, decimals: 2, unit: "V", slips: [[th, "That is without the load. The load pulls it down."]] as Numbers }]),
        ...(level === 3 ? [{ label: "Largest power that any load could take", kind: "number" as const, answer: most, decimals: 2, unit: "mW", slips: [[th ** 2 / rt, "Half of the voltage is at the load then, so it is $V^2 / 4R$."], [vl ** 2 / load, "That is the power in this load. The largest comes when the load equals the Thevenin resistance."]] as Numbers }] : []),
      ],
      idea: "Two resistors in series share the voltage in the ratio of their values. Seen from the output, the circuit is a source with one resistor.",
      steps: [
        { title: "Divider", explain: `$${V} \\cdot \\dfrac{${r2}}{${r1} + ${r2}} = ${round(th, 3)}$ V.${level === 1 ? ` The current is $${V} / ${r1 + r2} = ${round(V / (r1 + r2), 4)}$ mA.` : ""}` },
        ...(level === 1 ? [] : [
          { title: "Resistance seen from the output", explain: `Replace the source by a wire. Then R₁ and R₂ are in parallel: $\\dfrac{${r1} \\cdot ${r2}}{${r1} + ${r2}} = ${round(rt, 3)}$ kΩ.` },
          { title: "Connect the load", explain: `Again a divider: $${round(th, 3)} \\cdot \\dfrac{${load}}{${round(rt, 3)} + ${load}} = ${round(vl, 3)}$ V.` },
        ]),
        ...(level === 3 ? [{ title: "Largest power", explain: `With a load of ${round(rt, 3)} kΩ: $\\dfrac{${round(th, 3)}^2}{4 \\cdot ${round(rt, 3)}} = ${round(most, 3)}$ mW.` }] : []),
      ],
    };
  },
};

const transient: Drill = {
  id: "rc-circuits",
  course,
  title: "RC charging",
  about: "Time constant, and the voltage at any moment",
  make(luck, level) {
    const V = luck.pick([5, 9, 10, 12]), R = luck.pick([1, 2.2, 4.7, 10, 22, 47]), C = luck.pick([0.1, 0.47, 1, 2.2, 10]), tau = R * C, t = round(tau * luck.pick([0.5, 1, 1.5, 2]), 2), falls = level > 1 && luck.next() < 0.5, v = falls ? V * Math.exp(-t / tau) : V * (1 - Math.exp(-t / tau)), part = luck.pick([50, 80, 90]), goal = falls ? round((V * (100 - part)) / 100, 2) : round((V * part) / 100, 2); // kΩ · µF = ms
    return {
      question: `A capacitor of **${C} µF** is ${falls ? `charged to **${V} V** and then discharged through **${R} kΩ**` : `empty and then charged from **${V} V** through **${R} kΩ**`}.`,
      asks: [
        { label: "Time constant", kind: "number", answer: tau, decimals: 2, unit: "ms" },
        { label: `Voltage after ${t} ms`, kind: "number", answer: v, decimals: 2, unit: "V", slips: [[V - v, falls ? "That is how much it has lost." : "That is what is still missing."]] },
        ...(level === 3 ? [{ label: `Time until it is at ${goal} V`, kind: "number" as const, answer: falls ? -tau * Math.log(goal / V) : -tau * Math.log(1 - goal / V), decimals: 2, unit: "ms", slips: [[falls ? -tau * Math.log(1 - goal / V) : -tau * Math.log(goal / V), falls ? "That is the time for charging up to it." : "That is the time for falling to it."]] as Numbers }] : []),
      ],
      idea: falls ? "$v = V e^{-t/\\tau}$ with $\\tau = RC$. After each $\\tau$, 37 % are left." : "$v = V (1 - e^{-t/\\tau})$ with $\\tau = RC$. After one $\\tau$ it has 63 %, after five practically all.",
      steps: [
        { title: "Time constant", explain: `$${R} \\cdot 10^3 \\cdot ${C} \\cdot 10^{-6} = ${round(tau, 4)} \\cdot 10^{-3}$ s, so ${round(tau, 4)} ms.` },
        { title: "Voltage", explain: falls ? `$${V} \\cdot e^{-${t}/${round(tau, 4)}} = ${round(v, 3)}$ V.` : `$${V} \\cdot (1 - e^{-${t}/${round(tau, 4)}}) = ${round(v, 3)}$ V.` },
        ...(level === 3 ? [{ title: "Solve for the time", explain: falls ? `$t = -\\tau \\ln \\dfrac{${goal}}{${V}} = ${round(-tau * Math.log(goal / V), 3)}$ ms.` : `$t = -\\tau \\ln\\left(1 - \\dfrac{${goal}}{${V}}\\right) = ${round(-tau * Math.log(1 - goal / V), 3)}$ ms.` }] : []),
      ],
    };
  },
};

const resonance: Drill = {
  id: "rlc-resonance",
  course,
  title: "Series RLC",
  about: "Impedance, resonance and quality factor",
  make(luck, level) {
    const R = luck.pick([5, 10, 20, 50, 100]), L = luck.pick([1, 2, 5, 10, 20, 50]), C = luck.pick([0.1, 0.22, 0.47, 1, 2.2, 4.7]), f0 = 1 / (2 * Math.PI * Math.sqrt(L * 1e-3 * C * 1e-6)), q = Math.sqrt((L * 1e-3) / (C * 1e-6)) / R, f = luck.pick([0.5, 1, 2, 5]) * 1000, xl = 2 * Math.PI * f * L * 1e-3, xc = 1 / (2 * Math.PI * f * C * 1e-6), z = Math.hypot(R, xl - xc);
    if (Math.abs(xl - xc) < R / 5 || z > 5000) return null;
    const near = Math.abs(f - f0) / f0 < 0.02;
    if (near) return null;
    return {
      question: `A resistor of **${R} Ω**, a coil of **${L} mH** and a capacitor of **${C} µF** are in series.`,
      asks: [
        { label: "Resonant frequency", kind: "number", answer: f0, decimals: 1, unit: "Hz", slips: [[f0 * 2 * Math.PI, "That is the angular frequency. Divide by 2π."]] },
        ...(level === 1 ? [{ label: "Impedance at resonance", kind: "number" as const, answer: R, unit: "Ω", slips: [[0, "Coil and capacitor cancel. The resistor stays."]] as Numbers }] : [{ label: `Impedance at ${f / 1000} kHz`, kind: "number" as const, answer: z, decimals: 1, unit: "Ω", slips: [[R + Math.abs(xl - xc), "They are at a right angle: add the squares and take the root."], [Math.hypot(R, xl + xc), "Coil and capacitor work against each other. Take one from the other."]] as Numbers }, { label: `At ${f / 1000} kHz the circuit behaves like a`, kind: "choice" as const, options: ["coil", "capacitor"], answer: xl > xc ? "coil" : "capacitor" }]),
        ...(level === 3 ? [{ label: "Quality factor", kind: "number" as const, answer: q, decimals: 2, slips: [[1 / q, "That is the other way round."]] as Numbers }, { label: "Bandwidth", kind: "number" as const, answer: f0 / q, decimals: 1, unit: "Hz" }] : []),
      ],
      idea: "The coil has $2\\pi f L$, the capacitor $1 / (2\\pi f C)$, and they work against each other. At resonance they are equal and cancel.",
      steps: [
        { title: "Resonance", explain: `$f_0 = \\dfrac{1}{2\\pi\\sqrt{LC}} = \\dfrac{1}{2\\pi\\sqrt{${L} \\cdot 10^{-3} \\cdot ${C} \\cdot 10^{-6}}} = ${round(f0, 2)}$ Hz. There the impedance is just ${R} Ω.` },
        ...(level === 1 ? [] : [
          { title: `At ${f / 1000} kHz`, explain: `$X_L = 2\\pi f L = ${round(xl, 2)}$ Ω and $X_C = \\dfrac{1}{2\\pi f C} = ${round(xc, 2)}$ Ω. The ${xl > xc ? "coil" : "capacitor"} is stronger.` },
          { title: "Impedance", explain: `$\\sqrt{${R}^2 + (${round(xl, 2)} - ${round(xc, 2)})^2} = ${round(z, 2)}$ Ω.` },
        ]),
        ...(level === 3 ? [{ title: "Quality factor and bandwidth", explain: `$Q = \\dfrac{1}{R}\\sqrt{\\dfrac{L}{C}} = ${round(q, 3)}$ and the bandwidth is $f_0 / Q = ${round(f0 / q, 2)}$ Hz.` }] : []),
      ],
    };
  },
};

export const CIRCUITS = [thevenin, transient, resonance];
