import type { WriteTx } from '@heynixie/core';
import type { LoopRecord } from '../state/types.ts';
import type { Opened } from './types.ts';

const WORDED_KINDS: ReadonlySet<LoopRecord['kind']> = new Set([
  'input',
  'context',
  'message',
  'call-input',
  'call-ended',
  'compacted',
  'settled',
  'renewed',
]);

// Opens the sealed payload of each record that carries words. An erased record reads as erased
// without a read, and a damaged one is reported, never dropped.
export function readPayloads(
  tx: WriteTx,
  records: readonly LoopRecord[],
): ReadonlyMap<string, Opened> {
  const opened = new Map<string, Opened>();

  for (const record of records) {
    if (!WORDED_KINDS.has(record.kind)) {
      continue;
    }

    const payload: Opened = record.erased ? { kind: 'erased' } : tx.readPayload(record.eventID);

    opened.set(record.eventID, payload);
  }

  return opened;
}
