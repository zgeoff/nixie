import { parseStored } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import type { PlaceAddedClear } from '../types.ts';
import { STORED_LEVEL } from './constants.ts';

const addedClear = z.object({
  kind: z.enum(['site', 'address', 'mail-domain', 'number']),
  level: STORED_LEVEL,
  key: z.string().min(1),
  addedBy: z.enum(['you', 'card', 'proposal']),
});

// Throws UnreadableEventError for a shape that nixie never writes.
export function parseAddedClear(clear: JsonObject): PlaceAddedClear {
  return parseStored('places.added', addedClear, clear);
}
