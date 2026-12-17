import type { ReadTx } from '@heynixie/kernel';
import type { LoopRecord } from '../state/types.ts';
import type { LoopScope } from '../types.ts';
import type { Opened } from './types.ts';

// The records whose words the model's next request carries.
export const MODEL_WORDED_KINDS: ReadonlySet<LoopRecord['kind']> = new Set([
  'input',
  'context',
  'heads-up',
  'message',
  'call-input',
  'call-ended',
  'compacted',
  'renewed',
]);

// Those, and why each request ended, which the owner reads in the transcript and the model never.
export const TRANSCRIPT_WORDED_KINDS: ReadonlySet<LoopRecord['kind']> = new Set([
  ...MODEL_WORDED_KINDS,
  'request-ended',
]);

// Opens the sealed payload of each record of the given kinds. An erased record reads as erased
// without a read, and a damaged one is reported, never dropped.
export async function readPayloads(
  tx: ReadTx<LoopScope>,
  records: readonly LoopRecord[],
  kinds: ReadonlySet<LoopRecord['kind']>,
): Promise<ReadonlyMap<string, Opened>> {
  const opened = new Map<string, Opened>();

  for (const record of records) {
    if (!kinds.has(record.kind)) {
      continue;
    }

    const payload: Opened = record.erased
      ? { kind: 'erased' }
      : await tx.readPayload(record.eventID);

    opened.set(record.eventID, payload);
  }

  return opened;
}
