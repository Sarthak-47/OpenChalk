import { ARRAYS, SORTING } from "./arrays";
import { COURSES } from "./courses";
import { DP, RECURSION } from "./dp";
import { GRAPHS } from "./graphs";
import { LISTS, STACKS, STRINGS } from "./strings";
import { HEAPS, TREES } from "./trees";
import { NUMPY } from "./numpy";
import { SQL } from "./sql";
import type { Problem } from "./types";

export * from "./types";
export const PROBLEMS: Problem[] = [...ARRAYS, ...SORTING, ...STRINGS, ...STACKS, ...LISTS, ...TREES, ...HEAPS, ...GRAPHS, ...RECURSION, ...DP, ...NUMPY, ...SQL, ...COURSES];
export const problemById = (id: string) => PROBLEMS.find((p) => p.id === id);
