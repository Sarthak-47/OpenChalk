import { describe, expect, it } from "vitest";
import { tilt } from "./shapes";

const forces = (N: number, f: number) => [{ label: "mg", angle_deg: 270 }, { label: "N", angle_deg: N }, { label: "f", angle_deg: f }];
const angles = (r: ReturnType<typeof tilt>) => r.forces.map((f) => f.angle_deg);

describe("forces on a slope", () => {
  it("tilts the normal force and friction, and leaves the weight straight down", () => {
    const r = tilt(forces(90, 180), 30);
    expect(angles(r)).toEqual([270, 60, 150]);
    expect(r.tilt).toBe(-30);
  });
  it("keeps angles that are already right, on either side", () => {
    expect(tilt(forces(120, 30), 30)).toEqual({ forces: forces(120, 30), tilt: 30 });
    expect(tilt(forces(60, 150), 30)).toEqual({ forces: forces(60, 150), tilt: -30 });
  });
  it("changes nothing on flat ground", () => {
    expect(tilt(forces(90, 180))).toEqual({ forces: forces(90, 180), tilt: 0 });
  });
});
