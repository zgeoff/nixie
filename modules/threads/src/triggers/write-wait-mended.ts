import type { WriteTx } from '@heynixie/kernel';
import { WAIT_KINDS, WAIT_SUBJECT_TYPE } from '../constants.ts';
import type { ThreadsScope, WaitBreak } from '../types.ts';
import type { WaitRow } from './types.ts';

// Clears what broke a wait whose trigger is offered and whose match fits it, so its waiter hears of
// the next break, and returns the mark the wait holds after. A refusal stays, because the thread
// that refused has ended.
export async function writeWaitMended(
  tx: WriteTx<ThreadsScope>,
  row: Pick<WaitRow, 'wait_id' | 'broken' | 'gone_since_ms'>,
): Promise<WaitBreak | null> {
  const subject = { type: WAIT_SUBJECT_TYPE, id: row.wait_id } as const;

  // The source is back, which also clears a mark its going left.
  if (row.gone_since_ms !== null) {
    await tx.append({ kind: WAIT_KINDS.gone, subject, clear: { goneSinceMs: null } });
  }

  if (row.broken === 'match') {
    await tx.append({ kind: WAIT_KINDS.broken, subject, clear: { reason: null } });
  }

  return row.broken === 'refused' ? 'refused' : null;
}
