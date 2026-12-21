import type { ReadTx } from '@heynixie/kernel';
import { readThreadRow } from '../state/read-thread-row.ts';
import type { ThreadRow } from '../state/read-thread-row.ts';
import type { ThreadsScope } from '../types.ts';
import { isThreadHeld } from './is-thread-held.ts';

export interface NextThread {
  readonly thread: ThreadRow | null;

  // When a thread that asked to look again, or a message with a time, is next due, or null.
  readonly nextAtMs: number | null;
}

// The open thread of the feature to step now: one that a crash cut mid-step, one that is due, or one
// with an unread message that wakes it, the longest waiting first. A held thread keeps its messages
// unread until a later round, after its hold is released, finds it here.
export async function readNextThread(
  tx: ReadTx<ThreadsScope>,
  feature: string,
  running: ReadonlySet<string>,
): Promise<NextThread> {
  const open = await tx.db
    .selectFrom('threads_threads')
    .select(['thread_id', 'is_stepping', 'next_at_ms'])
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

  const cut = free.find(
    (thread) =>
      thread.is_stepping === 1 || (thread.next_at_ms !== null && thread.next_at_ms <= tx.nowMs),
  );

  const ready = waking.find((message) => message.wakes_at_ms <= tx.nowMs);
  const nextID = cut?.thread_id ?? ready?.thread_id ?? null;

  const dueAtMs = [
    ...free.map((thread) => thread.next_at_ms).filter((atMs) => atMs !== null),
    ...waking.map((message) => message.wakes_at_ms).filter((atMs) => atMs > tx.nowMs),
  ];

  return {
    thread: nextID === null ? null : await readThreadRow(tx, nextID),
    nextAtMs: dueAtMs.length === 0 ? null : Math.min(...dueAtMs),
  };
}
