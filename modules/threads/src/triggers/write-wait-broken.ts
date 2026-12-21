import type { WriteTx } from '@heynixie/kernel';
import { WAIT_KINDS, WAIT_SUBJECT_TYPE } from '../constants.ts';
import type { ThreadsScope, WaitBreak } from '../types.ts';
import type { TriggerDeps, WaitRow } from './types.ts';

// Marks a wait that can no longer fire, and tells its waiter, once until it mends.
export async function writeWaitBroken(
  tx: WriteTx<ThreadsScope>,
  deps: Pick<TriggerDeps, 'getKnown'>,
  row: Pick<WaitRow, 'wait_id' | 'feature' | 'key' | 'broken'>,
  reason: WaitBreak,
): Promise<void> {
  if (row.broken !== null) {
    return;
  }

  await tx.append({
    kind: WAIT_KINDS.broken,
    subject: { type: WAIT_SUBJECT_TYPE, id: row.wait_id },
    clear: { reason },
  });

  const waiting = deps.getKnown().waiters.get(row.feature)?.waiting;
  const onWaitBroken = waiting?.options.onWaitBroken;

  if (waiting !== undefined && onWaitBroken !== undefined) {
    await waiting
      .getBinding()
      .runPort(tx.wired, (own) => onWaitBroken(own, { key: row.key, waitID: row.wait_id, reason }));
  }
}
