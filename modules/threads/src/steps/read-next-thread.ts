import type { ReadTx } from '@heynixie/kernel';
import { readThreadRow } from '../state/read-thread-row.ts';
import type { ThreadRow } from '../state/read-thread-row.ts';
import type { ThreadsScope } from '../types.ts';

export interface NextThread {
  readonly thread: ThreadRow | null;

  // When a thread that asked to look again is next due, or null when none did.
  readonly nextAtMs: number | null;
}

// The open thread of the feature to step now: one that a crash cut mid-step, one that is due, or one
// with an unread message that wakes it, the longest waiting first.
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

  const free = open.filter((thread) => !running.has(thread.thread_id));

  const waking =
    free.length === 0
      ? []
      : await tx.db
          .selectFrom('threads_messages')
          .select((eb) => ['thread_id', eb.fn.min('seq').as('seq')])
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

  const nextID = cut?.thread_id ?? waking.at(0)?.thread_id ?? null;
  const dueAtMs = free.map((thread) => thread.next_at_ms).filter((atMs) => atMs !== null);

  return {
    thread: nextID === null ? null : await readThreadRow(tx, nextID),
    nextAtMs: dueAtMs.length === 0 ? null : Math.min(...dueAtMs),
  };
}
