import type { WriteTx } from '@heynixie/kernel';
import { THREAD_KINDS, THREAD_SUBJECT_TYPE } from '../constants.ts';
import type { ThreadRow } from '../state/read-thread-row.ts';
import type { ThreadsScope } from '../types.ts';
import { pickInboxWaker } from './pick-inbox-waker.ts';
import { pickLowestWakesInRow } from './pick-lowest-wakes-in-row.ts';

// Fixes the count of wakes in a row that a step answers as the step begins: the lowest of the messages
// due that woke it, or the last count when none did.
export async function writeStepWoken(tx: WriteTx<ThreadsScope>, thread: ThreadRow): Promise<void> {
  const due = await tx.db
    .selectFrom('threads_messages')
    .select(['message_id', 'type', 'wakes_in_row', 'wake_chain', 'from_kind'])
    .where('thread_id', '=', thread.thread_id)
    .where('state', '=', 'unread')
    .where('wakes', '=', 1)
    .where('wakes_at_ms', '<=', tx.nowMs)
    .orderBy('seq')
    .execute();

  const previous =
    thread.wakes_in_row_from === null
      ? undefined
      : await tx.db
          .selectFrom('threads_messages')
          .select(['message_id', 'type', 'wakes_in_row', 'wake_chain', 'from_kind'])
          .where('message_id', '=', thread.wakes_in_row_from)
          .executeTakeFirst();

  // Reuse what woke a step that a crash cut. An unfinished turn also keeps its count while
  // it waits. A new turn that only hears about a late result keeps the previous count.
  const isContinuing = thread.is_stepping === 1 || thread.is_turn_open === 1;

  const isInboxWake =
    previous?.wake_chain === 'peer' || due.some((row) => row.wake_chain === 'peer');

  const continuing = isContinuing ? (previous ?? null) : null;
  const cut = thread.is_stepping === 1 ? (previous ?? null) : null;
  const woken = isInboxWake ? pickInboxWaker(continuing, due) : pickLowestWakesInRow(cut, due);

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
