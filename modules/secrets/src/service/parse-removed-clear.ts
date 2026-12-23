import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';

const removedClearSchema = z.object({
  ref: z.string(),
  outcome: z.enum(['confirmed', 'refused', 'unknown', 'not-attempted']),
});

type RemovedClear = z.output<typeof removedClearSchema>;

// Which secret was removed, and what its provider made of that.
export function parseRemovedClear(eventKind: string, clear: unknown): RemovedClear {
  return parseStored(eventKind, removedClearSchema, clear);
}
