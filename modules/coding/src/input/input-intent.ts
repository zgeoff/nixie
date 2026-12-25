import { z } from 'zod';

export const inputIntent = z.object({
  codingID: z.string(),
  externalID: z.string(),

  // The event that keeps the text.
  wordsID: z.string(),
  threadID: z.string().nullable(),
});

export type InputIntent = z.infer<typeof inputIntent>;
