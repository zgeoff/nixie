import type { WriteTx } from '@heynixie/kernel';
import { WAIT_KINDS, WAIT_SUBJECT_TYPE } from '../constants.ts';
import type { ThreadsScope, WaitBreak } from '../types.ts';
import type { WaitRow } from './types.ts';

// Clears a wait's mark once what broke it works again, so its waiter hears of the next break.
export async function writeWaitMended(
  tx: WriteTx<ThreadsScope>,
  row: Pick<WaitRow, 'wait_id' | 'broken'>,
  reason: WaitBreak,
): Promise<void> {
  if (row.broken !== reason) {
    return;
  }

  await tx.append({
    kind: WAIT_KINDS.broken,
    subject: { type: WAIT_SUBJECT_TYPE, id: row.wait_id },
    clear: { reason: null },
  });
}
