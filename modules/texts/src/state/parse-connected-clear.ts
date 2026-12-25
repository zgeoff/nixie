import { parseStored } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import { NUMBER_KINDS } from '../constants.ts';

const connectedClear = z.object({
  secretRef: z.string().min(1),
  actionID: z.string().min(1),
  startsAtMs: z.int(),
});

// Throws UnreadableEventError for a shape that nixie never writes.
export function parseConnectedClear(clear: JsonObject) {
  return parseStored(NUMBER_KINDS.connected, connectedClear, clear);
}
