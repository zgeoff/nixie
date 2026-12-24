import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { timerEventKinds } from '../constants.ts';

const storedFired = z.object({
  passed: z
    .object({
      topic: z.string(),
      key: z.string(),
      dueAtMs: z.int(),
      cameAtMs: z.int().nullable(),
      missed: z.int(),
      reason: z.enum(['too-late', 'catch-up-off', 'outside-hours']).nullable(),
    })
    .nullable(),
});

export type FiredClear = z.infer<typeof storedFired>;

// The one reader of what the end of a timer keeps in the clear: the time that came late or passed, or
// null for one that came on time. It throws UnreadableEventError for one that doesn't fit.
export function parseFiredClear(clear: unknown): FiredClear {
  return parseStored(timerEventKinds.fired, storedFired, clear);
}
