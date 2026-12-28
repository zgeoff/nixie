import type { JsonValue, ReadTx } from '@heynixie/kernel';
import type { ThreadsScope } from '../types.ts';
import { parseWaitSetPayload } from './parse-wait-set-payload.ts';
import type { WaitRow } from './types.ts';

// What the wait asks for, or undefined when the wait itself was forgotten or can't be read.
export async function readWaitMatch(
  tx: ReadTx<ThreadsScope>,
  row: Pick<WaitRow, 'event_id' | 'is_forgotten'>,
): Promise<JsonValue | undefined> {
  if (row.is_forgotten === 1) {
    return undefined;
  }

  const read = await tx.readPayload(row.event_id);

  return read.kind === 'present' ? parseWaitSetPayload(read.payload).match : undefined;
}
