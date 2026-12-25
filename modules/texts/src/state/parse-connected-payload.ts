import { parseStored } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import { NUMBER_KINDS } from '../constants.ts';

const connectedPayload = z.object({ number: z.string().min(1), accountID: z.string().min(1) });

// Throws UnreadableEventError for a shape that nixie never writes.
export function parseConnectedPayload(payload: JsonObject) {
  return parseStored(NUMBER_KINDS.connected, connectedPayload, payload);
}
