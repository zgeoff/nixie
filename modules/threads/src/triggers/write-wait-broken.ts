import type { WriteTx } from '@heynixie/kernel';
import { WAIT_KINDS, WAIT_SUBJECT_TYPE } from '../constants.ts';
import type { ThreadsScope, WaitBreak } from '../types.ts';
import type { TriggerDeps, WaitRow } from './types.ts';

// Tells the waiter that a wait can no longer fire, then marks it, once until it mends. A waiter that
// throws leaves the wait unmarked, with its own writes rolled back, so the next check tells it again.
export async function writeWaitBroken(
  tx: WriteTx<ThreadsScope>,
  deps: Pick<TriggerDeps, 'getKnown'>,
  row: Pick<WaitRow, 'wait_id' | 'feature' | 'key' | 'broken'>,
  reason: WaitBreak,
): Promise<void> {
  if (row.broken !== null) {
    return;
  }

  const waiting = deps.getKnown().waiters.get(row.feature)?.waiting;
  const onWaitBroken = waiting?.options.onWaitBroken;

  if (waiting !== undefined && onWaitBroken !== undefined) {
    await waiting
      .getBinding()
      .runPort(tx.wired, (own) => onWaitBroken(own, { key: row.key, waitID: row.wait_id, reason }));
  }

  await tx.append({
    kind: WAIT_KINDS.broken,
    subject: { type: WAIT_SUBJECT_TYPE, id: row.wait_id },
    clear: { reason },
  });
}
