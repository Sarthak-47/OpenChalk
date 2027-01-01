/** One practice problem. problems.test.ts runs every solution against its tests and measures how its work grows. */
export const TOPICS = [
  "Arrays",
  "Searching and sorting",
  "Strings and hashing",
  "Stacks and queues",
  "Linked lists",
  "Trees",
  "Heaps and greedy",
  "Graphs",
  "Recursion and backtracking",
  "Dynamic programming",
  "numpy and machine learning",
  "From your other courses",
] as const;
export type Topic = (typeof TOPICS)[number];

/** How work grows with the size of the input. */
export type Cost = "1" | "log n" | "n" | "n log n" | "n²" | "n³" | "2ⁿ";

export interface Case {
  /** What the function is given. {"list": [1, 2]} is a chain of nodes, {"tree": [1, null, 2]} a tree, level by level. */
  args: unknown[];
  /** For a class: each call in turn, as [method, ...values]. */
  ops?: [string, ...unknown[]][];
  out: unknown;
}

export interface Spec {
  fn?: string;
  cls?: string;
  /** The answer is this argument, changed in place. */
  changes?: number;
  unordered?: boolean;
  /** How close a decimal has to be. */
  near?: number;
  /** Python that decides, from got, args and want, where more than one answer is right. */
  check?: string;
}

export interface Problem {
  id: string;
  title: string;
  topic: Topic;
  /** 1 warm-up, 2 standard, 3 hard. */
  level: 1 | 2 | 3;
  ask: string;
  spec: Spec;
  start: string;
  tests: Case[];
  /** From a nudge to nearly there. They never give the code. */
  hints: string[];
  solution: string;
  /** What the solution costs, and Python that makes arguments of size n to measure it with. Not for numpy, whose work cannot be counted in lines. */
  cost: Cost;
  make?: string;
  sizes?: number[];
}
