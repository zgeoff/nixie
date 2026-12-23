import type { ReadTx } from '@heynixie/kernel';
import type { LoopRecord } from '../state/types.ts';
import type { LoopScope } from '../types.ts';
import type { Opened } from './types.ts';

// The records whose words the model's next request carries.
export const MODEL_WORDED_KINDS: ReadonlySet<LoopRecord['kind']> = new Set([
  'input',
  'context',
  'opened',
  'heads-up',
  'message',
  'tool-use-input',
  'tool-use-ended',
  'compacted',
  'renewed',
  'news',
  'task-state',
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
  const worded = records.filter((record) => kinds.has(record.kind));

  const opened = await tx.readPayloads(
    worded.filter((record) => !record.erased).map((record) => record.eventID),
  );

  const erased = worded.filter((record) => record.erased);

  return new Map<string, Opened>([
    ...opened,
    ...erased.map((record) => [record.eventID, { kind: 'erased' }] as const),
  ]);
}
