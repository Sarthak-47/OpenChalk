import { CIRCUITS } from "./circuits";
import { COA } from "./coa";
import { DBMS } from "./dbms";
import { DIGITAL } from "./digital";
import { DSA } from "./dsa";
import { MATHS } from "./maths";
import { ML } from "./ml";
import { NETWORKS } from "./networks";
import { OS } from "./os";

export const DRILLS = [...OS, ...NETWORKS, ...DBMS, ...DSA, ...COA, ...DIGITAL, ...ML, ...MATHS, ...CIRCUITS];
export const drillById = (id: string) => DRILLS.find((d) => d.id === id);
