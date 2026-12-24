import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { STOPPED_KIND } from '../constants.ts';

const storedSend = z.object({ actionID: z.string(), sendID: z.string() });
const storedStopped = z.object({ sends: z.array(storedSend) });

export type StoppedClear = z.infer<typeof storedStopped>;

// The one reader of what a stop keeps in the clear. It throws UnreadableEventError for one that
// doesn't fit.
export function parseStoppedClear(clear: unknown): StoppedClear {
  return parseStored(STOPPED_KIND, storedStopped, clear);
}
