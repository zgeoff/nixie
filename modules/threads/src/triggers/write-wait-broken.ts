import type { WriteTx } from '@heynixie/kernel';
import { WAIT_KINDS, WAIT_SUBJECT_TYPE } from '../constants.ts';
import type { ThreadsScope, WaitBreak } from '../types.ts';
import type { TriggerDeps, WaitRow } from './types.ts';

// Tells whoever hears the wait that it can no longer fire, then marks it, once until it mends. A
// waiter that throws leaves the wait unmarked, with its own writes rolled back, so the next check
// tells it again. Nobody waits for more from a wait past its end, so nobody is told of it.
export async function writeWaitBroken(
  tx: WriteTx<ThreadsScope>,
  deps: Pick<TriggerDeps, 'getKnown' | 'tellBroken'>,
  row: Pick<
    WaitRow,
    'wait_id' | 'feature' | 'key' | 'broken' | 'thread_id' | 'trigger_name' | 'until_ms'
  >,
  reason: WaitBreak,
): Promise<void> {
  if (row.until_ms !== null && row.until_ms <= tx.nowMs) {
    return;
  }

  if (row.broken !== null && reason !== 'forgotten') {
    return;
  }

  if (row.thread_id !== null && reason !== 'forgotten') {
    await deps.tellBroken(tx.wired, row.thread_id, {
      waitID: row.wait_id,
      on: row.trigger_name,
      reason,
    });
  }

  const waiting =
    row.thread_id === null ? deps.getKnown().waiters.get(row.feature)?.waiting : undefined;

  const onWaitBroken = waiting?.options.onWaitBroken;

  if (waiting !== undefined && onWaitBroken !== undefined) {
    await waiting
      .getBinding()
      .runPort(tx.wired, (own) => onWaitBroken(own, { key: row.key, waitID: row.wait_id, reason }));
  }

  // A forget ends the wait in this same commit. Only a wait that remains can carry a mark.
  if (reason === 'forgotten') {
    return;
  }

  await tx.append({
    kind: WAIT_KINDS.broken,
    subject: { type: WAIT_SUBJECT_TYPE, id: row.wait_id },
    clear: { reason },
  });
}
