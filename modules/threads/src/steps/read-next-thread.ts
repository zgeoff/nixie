import type { ReadTx } from '@heynixie/kernel';
import { readThreadRow } from '../state/read-thread-row.ts';
import type { ThreadRow } from '../state/read-thread-row.ts';
import type { ThreadsScope } from '../types.ts';
import { isThreadHeld } from './is-thread-held.ts';
import { pickNextThreadID } from './pick-next-thread-id.ts';

export interface NextThread {
  readonly thread: ThreadRow | null;

  // When a thread that asked to look again, or a message with a time, is next due, or null.
  readonly nextAtMs: number | null;
}

// The open thread of the feature to step now: one that a crash cut mid-step, one whose turn the user
// interrupted, one that is due, or one with an unread message that wakes it, the longest waiting first, and one whose last step failed
// after all the others. A held thread waits for a round after its hold is released.
export async function readNextThread(
  tx: ReadTx<ThreadsScope>,
  feature: string,
  running: ReadonlySet<string>,
  failed: ReadonlySet<string>,
): Promise<NextThread> {
  const open = await tx.db
    .selectFrom('threads_threads')
    .select(['thread_id', 'is_stepping', 'is_interrupted', 'next_at_ms'])
    .where('feature', '=', feature)
    .where('state', '=', 'open')
    .execute();

  const holds = await tx.readHolds();

  const free = open.filter(
    (thread) => !running.has(thread.thread_id) && !isThreadHeld(holds, thread.thread_id),
  );

  const waking =
    free.length === 0
      ? []
      : await tx.db
          .selectFrom('threads_messages')
          .select((eb) => [
            'thread_id',
            eb.fn.min('seq').as('seq'),
            eb.fn.min('wakes_at_ms').as('wakes_at_ms'),
          ])
          .where(
            'thread_id',
            'in',
            free.map((thread) => thread.thread_id),
          )
          .where('state', '=', 'unread')
          .where('wakes', '=', 1)
          .groupBy('thread_id')
          .orderBy('seq')
          .execute();

  const cut = free.filter(
    (thread) =>
      thread.is_stepping === 1 ||
      thread.is_interrupted === 1 ||
      (thread.next_at_ms !== null && thread.next_at_ms <= tx.nowMs),
  );

  const ready = waking.filter((message) => message.wakes_at_ms <= tx.nowMs);

  const nextID = pickNextThreadID(
    [...cut, ...ready].map((thread) => thread.thread_id),
    failed,
  );

  const dueAtMs = [
    ...free.map((thread) => thread.next_at_ms).filter((atMs) => atMs !== null),
    ...waking.map((message) => message.wakes_at_ms).filter((atMs) => atMs > tx.nowMs),
  ];

  return {
    thread: nextID === null ? null : await readThreadRow(tx, nextID),
    nextAtMs: dueAtMs.length === 0 ? null : Math.min(...dueAtMs),
  };
}
