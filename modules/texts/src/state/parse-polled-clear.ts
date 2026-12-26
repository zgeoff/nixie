import { parseStored } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import { NUMBER_KINDS } from '../constants.ts';

const polledClear = z.object({ placeMs: z.int() });

// Throws UnreadableEventError for a shape that nixie never writes.
export function parsePolledClear(clear: JsonObject) {
  return parseStored(NUMBER_KINDS.polled, polledClear, clear);
}
