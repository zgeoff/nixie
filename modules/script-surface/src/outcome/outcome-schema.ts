import { field } from '@heynixie/kernel';
import { z } from 'zod';

const action = z.object({
  operation: z.string(),
  became: z.string(),
  times: z.int().positive(),
  why: field.outsideText().exactOptional(),
});

const words = {
  // A script loses the mark of where its words came from, so all of what it gives is from outside.
  result: z.unknown().meta({ field: 'outside-text' }).exactOptional(),
  why: field.outsideText().exactOptional(),
  actions: z.array(action),
  pictures: z.array(z.object({ fileID: field.file({ isShown: true }) })),
};

export const outcomeSchema = z.object({
  state: z.enum(['running', 'waits', 'returned', 'threw', 'stopped']),
  ...words,
});

// What a script's end keeps under seal.
export const reportedPayload = z.object(words);
