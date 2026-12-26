import { parseStored } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';

const signedInPayload = z.object({ address: z.string().min(1) });

// Throws UnreadableEventError for a shape that nixie never writes.
export function parseSignedInPayload(kind: string, payload: JsonObject) {
  return parseStored(kind, signedInPayload, payload);
}
