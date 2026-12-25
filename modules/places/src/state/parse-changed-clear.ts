import { parseStored } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import type { PlaceChangedClear } from '../types.ts';
import { STORED_LEVEL } from './constants.ts';

const changedClear = z.object({
  level: STORED_LEVEL.exactOptional(),
  isRenamed: z.literal(true).exactOptional(),
});

// Throws UnreadableEventError for a shape that nixie never writes.
export function parseChangedClear(clear: JsonObject): PlaceChangedClear {
  return parseStored('places.changed', changedClear, clear);
}
