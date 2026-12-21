import type { WriteTx } from '@heynixie/kernel';
import { THREAD_KINDS, THREAD_SUBJECT_TYPE } from '../constants.ts';
import type { ThreadRow } from '../state/read-thread-row.ts';
import type { ThreadsScope } from '../types.ts';
import { pickLowestWakesInRow } from './pick-lowest-wakes-in-row.ts';

// Fixes the count of wakes in a row that a step answers as the step begins: the lowest count of the
// messages due that woke it. Nothing the step takes later changes it, such as a timer that comes
// due while it runs. A step that nothing woke carries the last count on.
export async function writeStepWoken(tx: WriteTx<ThreadsScope>, thread: ThreadRow): Promise<void> {
  const due = await tx.db
    .selectFrom('threads_messages')
    .select(['message_id', 'type', 'wakes_in_row'])
    .where('thread_id', '=', thread.thread_id)
    .where('state', '=', 'unread')
    .where('wakes', '=', 1)
    .where('wakes_at_ms', '<=', tx.nowMs)
    .orderBy('seq')
    .execute();

  // A step cut after it took what woke it runs again as woken by that message too, beside any
  // that came due since.
  const current =
    thread.is_stepping === 1 && thread.woken_by !== null && thread.wakes_in_row_from !== null
      ? {
          message_id: thread.wakes_in_row_from,
          type: thread.woken_by,
          wakes_in_row: thread.wakes_in_row,
        }
      : null;

  const woken = pickLowestWakesInRow(current, due);

  if (
    woken === null ||
    (thread.woken_by !== null && woken.message_id === thread.wakes_in_row_from)
  ) {
    return;
  }

  await tx.append({
    kind: THREAD_KINDS.stepWoken,
    subject: { type: THREAD_SUBJECT_TYPE, id: thread.thread_id },
    clear: { messageID: woken.message_id, type: woken.type, wakesInRow: woken.wakes_in_row },
  });
}
