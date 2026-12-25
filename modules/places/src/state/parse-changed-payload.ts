import { parseStored } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import type { PlaceChangedPayload } from '../types.ts';
import { STORED_NAME } from './constants.ts';

const changedPayload = z.object({ name: STORED_NAME.exactOptional() });

// Throws UnreadableEventError for a shape that nixie never writes.
export function parseChangedPayload(payload: JsonObject): PlaceChangedPayload {
  return parseStored('places.changed', changedPayload, payload);
}
