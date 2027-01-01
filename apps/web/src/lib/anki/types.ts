import type { Card } from "ts-fsrs";
import type { CardInput } from "../cards";

/** The little that is asked of a database inside a package. */
export interface Inside {
  exec(sql: string): void;
  prepare(sql: string): { all(...args: (string | number)[]): Record<string, unknown>[]; run(...args: (string | number)[]): unknown };
  close(): void;
}

export interface Picture {
  mime: string;
  data: Uint8Array;
}

export interface FromAnki {
  /** Of the deck, or of the one that holds them all. */
  name: string;
  /** Cards, with pictures called by their name in the package. */
  cards: (Omit<CardInput, "status" | "origin"> & { fsrs?: Card })[];
  pictures: Map<string, Picture>;
  /** Cards past the limit, suspended ones, and those with nothing to ask or to show. */
  over: number;
  suspended: number;
  empty: number;
  /** How many bring their progress along. */
  learned: number;
  /** Pictures that are missing, too large, or of a kind a card cannot show. Their cards name them. */
  unseen: number;
}
