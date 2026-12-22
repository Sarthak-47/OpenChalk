import type { DatabaseSync } from "node:sqlite";
import { insertCards } from "./cards";
import { createStudySet } from "./db";
import { ingestText } from "./ingest";

/**
 * A ready-made study set so a first-time user can try everything in one
 * click. The notes are original, written for OpenChalk.
 */

export const DEMO_TITLE = "Demo: DC circuit analysis";

const NOTES = `DC circuit analysis — first-year notes

1. Ohm's law
Ohm's law states that the current through a conductor is proportional to the voltage across it: V = IR, where V is in volts, I in amperes and R in ohms. It holds for ohmic conductors at constant temperature. A diode or a filament lamp is non-ohmic: its V–I graph is not a straight line.

2. Kirchhoff's laws
Kirchhoff's current law (KCL): the algebraic sum of currents entering a node is zero. It follows from conservation of charge. Take currents entering as positive and leaving as negative, then write one equation per node except the reference node.
Kirchhoff's voltage law (KVL): the algebraic sum of voltages around any closed loop is zero. It follows from conservation of energy. Walk around the loop in one direction; a rise from − to + across a source counts positive, a drop across a resistor in the direction of current counts negative.

3. Series and parallel resistors
Resistors in series add: R_eq = R1 + R2 + ... + Rn. The same current flows through each resistor.
Resistors in parallel combine as 1/R_eq = 1/R1 + 1/R2 + ... + 1/Rn, and each has the same voltage across it. For two resistors, R_eq = R1 R2 / (R1 + R2), which is always smaller than the smaller resistor.

4. Power
Power dissipated in a resistor is P = VI = I^2 R = V^2 / R, measured in watts. A source delivers power P = V I when current leaves its positive terminal.

5. Dividers
Voltage divider: for two resistors in series across a source Vs, the voltage across R2 is V2 = Vs R2 / (R1 + R2).
Current divider: for two resistors in parallel fed by a total current I, the current through R2 is I2 = I R1 / (R1 + R2). Note that the other resistor appears on top.

6. Worked example
A 24 V source feeds R1 = 4 Ω in series with a parallel pair R2 = 6 Ω and R3 = 12 Ω. Find the current through R3.
Step 1: the parallel pair is R_p = 6 × 12 / (6 + 12) = 4 Ω.
Step 2: the total resistance is R = 4 + 4 = 8 Ω, so the source current is I = 24 / 8 = 3 A.
Step 3: the voltage across the pair is V_p = 3 × 4 = 12 V.
Step 4: the current through R3 is I3 = 12 / 12 = 1 A. Check with the current divider: I3 = 3 × 6 / (6 + 12) = 1 A.

7. Thevenin's theorem
Thevenin's theorem: any linear two-terminal network can be replaced by a voltage source V_th in series with a resistance R_th. V_th is the open-circuit voltage at the terminals. R_th is found by turning off independent sources (voltage sources shorted, current sources opened) and finding the resistance seen from the terminals. Norton's equivalent is a current source I_N = V_th / R_th in parallel with the same R_th.

8. Maximum power transfer
A load receives maximum power when R_L = R_th, and the maximum power is P_max = V_th^2 / (4 R_th). At that point the efficiency is only 50%, which is why power systems do not run at maximum power transfer.
`;

const CARDS = [
  { tag: "Ohm's law", front: "State Ohm's law, with units.", back: "$V = IR$: volts = amperes × ohms, for ohmic conductors at constant temperature." },
  { tag: "Kirchhoff's laws", front: "Kirchhoff's current law follows from conservation of ___.", back: "charge" },
  { tag: "Kirchhoff's laws", front: "Kirchhoff's voltage law follows from conservation of ___.", back: "energy" },
  { tag: "Series and parallel", front: "Equivalent of two resistors in parallel?", back: "$R_{eq} = \\dfrac{R_1 R_2}{R_1 + R_2}$, always smaller than the smaller resistor." },
  { tag: "Power", front: "Three forms of the power in a resistor?", back: "$P = VI = I^2 R = \\dfrac{V^2}{R}$" },
  { tag: "Thevenin's theorem", front: "How do you find $R_{th}$?", back: "Turn off independent sources (short voltage sources, open current sources), then find the resistance seen from the terminals." },
  { tag: "Maximum power transfer", front: "Condition for maximum power transfer, and the maximum power?", back: "$R_L = R_{th}$, and $P_{max} = \\dfrac{V_{th}^2}{4R_{th}}$ (efficiency 50%)." },
];

export function createDemoSet(db: DatabaseSync): string {
  const set = createStudySet(db, DEMO_TITLE, "Electrical, sem 1");
  ingestText(db, set.id, "DC circuit notes (demo)", NOTES);
  insertCards(
    db,
    set.id,
    CARDS.map((c) => ({ kind: "basic" as const, front: c.front, back: c.back, tag: c.tag, origin: "manual" as const, status: "active" as const })),
  );
  return set.id;
}
