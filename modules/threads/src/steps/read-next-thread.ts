import type { ReadTx } from '@heynixie/kernel';
import { collectThreadSubjects } from '../state/collect-thread-subjects.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import type { ThreadRow } from '../state/read-thread-row.ts';
import type { ThreadsScope } from '../types.ts';
import { isCauseHeld } from './is-cause-held.ts';
import { pickNextThreadID } from './pick-next-thread-id.ts';

export interface NextThread {
  readonly thread: ThreadRow | null;

  // When a thread that asked to look again, or a message with a time, is next due, or null.
  readonly nextAtMs: number | null;
}

// The feature whose threads are listed, and whether its runner steps them through a pause of all
// of nixie.
interface ListedRunner {
  readonly feature: string;
  readonly runsWhileHeld: boolean;
}

// The open thread of the feature to step now: one that a crash cut mid-step, one whose turn the user
// interrupted, one that is due, or one with an unread message that wakes it, the longest waiting first, and one whose last step failed
// after all the others. A held thread waits for a round after its hold is released.
export async function readNextThread(
  tx: ReadTx<ThreadsScope>,
  runner: ListedRunner,
  running: ReadonlySet<string>,
  failed: ReadonlySet<string>,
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
    .where('feature', '=', runner.feature)
    .where('state', '=', 'open')
    .execute();

  const free: typeof open = [];

  for (const thread of open) {
    if (running.has(thread.thread_id)) {
      continue;
    }

    const state = await tx.readCauseState(collectThreadSubjects(thread));

    if (!isCauseHeld(state.held, runner.runsWhileHeld)) {
      free.push(thread);
    }
  }

  // A forget takes away a message's wake. A run that was opened to read it still needs a step, or it
  // would never end.
  const working = free.flatMap((thread) => (thread.run_id === null ? [] : [thread.thread_id]));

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
          .where((eb) =>
            eb.or([
              eb('wakes', '=', 1),
              eb.and([eb('is_forgotten', '=', 1), eb('thread_id', 'in', working)]),
            ]),
          )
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
