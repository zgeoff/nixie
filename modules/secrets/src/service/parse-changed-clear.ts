import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';

const changedClearSchema = z.object({ ref: z.string() });

type ChangedClear = z.output<typeof changedClearSchema>;

// Which secret's own sites an event changed, readable after an erasure.
export function parseChangedClear(eventKind: string, clear: unknown): ChangedClear {
  return parseStored(eventKind, changedClearSchema, clear);
}
