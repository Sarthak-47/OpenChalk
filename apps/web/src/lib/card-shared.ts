import { z } from "zod";

/** What a student may type on a card. */
export const CARD_TEXT = {
  front: z.string().trim().min(1).max(20_000),
  back: z.string().trim().min(1).max(20_000),
  tag: z.string().trim().max(200).optional(),
};
