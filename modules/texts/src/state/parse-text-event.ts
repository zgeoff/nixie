import { parseStored } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import { TEXT_KINDS } from '../constants.ts';

const arrivedClear = z.object({
  providerID: z.string().min(1),
  receivedAtMs: z.int(),
  numberID: z.string().min(1).nullable(),
});

const sentClear = z.object({ providerID: z.string().min(1).nullable(), sentAtMs: z.int() });

// Throws UnreadableEventError for a shape that nixie never writes.
export function parseTextEvent(kind: string, clear: JsonObject) {
  if (kind === TEXT_KINDS.arrived) {
    const arrived = parseStored(kind, arrivedClear, clear);

    return {
      direction: 'in',
      providerID: arrived.providerID,
      atMs: arrived.receivedAtMs,
      numberID: arrived.numberID,
    } as const;
  }

  const sent = parseStored(kind, sentClear, clear);

  return {
    direction: 'out',
    providerID: sent.providerID,
    atMs: sent.sentAtMs,
    numberID: null,
  } as const;
}
