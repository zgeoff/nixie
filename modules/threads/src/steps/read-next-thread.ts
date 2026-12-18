import type { ReadTx } from '@heynixie/kernel';
import { collectThreadSubjects } from '../state/collect-thread-subjects.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import type { ThreadRow } from '../state/read-thread-row.ts';
import type { ThreadsScope } from '../types.ts';

export interface NextThread {
  readonly thread: ThreadRow | null;

  // When a thread that asked to look again, or a message with a time, is next due, or null.
  readonly nextAtMs: number | null;
}

// The open thread of the feature to step now: one that a crash cut mid-step, one the user
// interrupted, one that is due, or one with an unread message that wakes it, the longest waiting first.
export async function readNextThread(
  tx: ReadTx<ThreadsScope>,
  feature: string,
  running: ReadonlySet<string>,
): Promise<NextThread> {
  const open = await tx.db
    .selectFrom('threads_threads')
    .select([
      'thread_id',
      'cause',
      'run_type',
      'run_id',
      'is_stepping',
      'is_interrupted',
      'next_at_ms',
    ])
    .where('feature', '=', feature)
    .where('state', '=', 'open')
    .execute();

  const free: typeof open = [];

  // A held thread keeps its messages unread. Lifting the hold commits, which looks here again.
  for (const thread of open) {
    if (!running.has(thread.thread_id)) {
      const holds = await tx.readHolds(collectThreadSubjects(thread));

      if (holds.length === 0) {
        free.push(thread);
      }
    }
  }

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
      thread.is_stepping === 1 ||
      thread.is_interrupted === 1 ||
      (thread.next_at_ms !== null && thread.next_at_ms <= tx.nowMs),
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
