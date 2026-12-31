import type { ReadTx } from '@heynixie/kernel';
import type { ThreadsScope } from '../types.ts';
import { parseWaitSetPayload } from './parse-wait-set-payload.ts';
import type { WaitRow } from './types.ts';

// Why the wait was set, or null when its setter gave no note or the wait can't be read.
export async function readWaitNote(
  tx: ReadTx<ThreadsScope>,
  row: Pick<WaitRow, 'event_id' | 'is_forgotten'>,
): Promise<string | null> {
  if (row.is_forgotten === 1) {
    return null;
  }

  const read = await tx.readPayload(row.event_id);

  return read.kind === 'present' ? parseWaitSetPayload(read.payload).note : null;
}
