import { parseStored } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import type { PlaceAddedPayload } from '../types.ts';
import { STORED_NAME } from './constants.ts';

const addedPayload = z.object({ place: z.string().min(1), name: STORED_NAME });

// Throws UnreadableEventError for a shape that nixie never writes.
export function parseAddedPayload(payload: JsonObject): PlaceAddedPayload {
  return parseStored('places.added', addedPayload, payload);
}
