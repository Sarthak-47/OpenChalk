import type { Solution, WorkCheck } from "./solve";

/** What a chat about working keeps, beside what was said in it. */
export interface WorkState {
  problem: string;
  working: string;
  solution?: Solution;
  check?: WorkCheck;
  /** Help taken: 0 the givens, 1 the key idea, then one more for each step. */
  shown?: number;
}
