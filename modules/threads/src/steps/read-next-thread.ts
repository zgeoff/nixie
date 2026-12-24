import type { ReadTx } from '@heynixie/kernel';
import { collectThreadSubjects } from '../state/collect-thread-subjects.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import type { ThreadRow } from '../state/read-thread-row.ts';
import type { ThreadsScope } from '../types.ts';
import { pickNextThreadID } from './pick-next-thread-id.ts';
import { pickStepScope } from './pick-step-scope.ts';
import type { RunsWhileHeld } from './pick-step-scope.ts';
import { readUserWork } from './read-user-work.ts';
import type { UserWork } from './read-user-work.ts';

export interface NextThread {
  readonly thread: ThreadRow | null;

  // When a thread that asked to look again, or a message with a time, is next due, or null.
  readonly nextAtMs: number | null;
}

// The feature whose threads are listed, and what goes on of them in a pause of all of nixie.
interface ListedRunner {
  readonly feature: string;
  readonly runsWhileHeld: RunsWhileHeld;
}

// The open thread of the feature to step now: one cut mid-step, interrupted or due, then the one whose
// waking message waited longest, and one whose last step failed after all the others. One that a pause
// leaves to the user steps only for them.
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
      'is_user_turn',
      'is_turn_full',
    ])
    .where('feature', '=', runner.feature)
    .where('state', '=', 'open')
    .execute();

  const free: typeof open = [];
  const forUser: { readonly threadID: string; readonly work: UserWork }[] = [];

  for (const thread of open) {
    if (running.has(thread.thread_id)) {
      continue;
    }

    const state = await tx.readCauseState(collectThreadSubjects(thread));

    const scope = pickStepScope(state.held, runner.runsWhileHeld);

    if (scope === 'any') {
      free.push(thread);
    }

    if (scope === 'user') {
      forUser.push({ threadID: thread.thread_id, work: await readUserWork(tx, thread) });
    }
  }

  // A forget takes away a message's wake. A run that was opened to read it still needs a step, or it
  // would never end.
  const working = free.flatMap((thread) => (thread.run_id === null ? [] : [thread.thread_id]));

  // A full turn waits for its own time, or for the user.
  const hearing = free.filter((thread) => thread.is_turn_full === 0);

  const waking =
    hearing.length === 0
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
            hearing.map((thread) => thread.thread_id),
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

  const ready = [
    ...waking
      .filter((message) => message.wakes_at_ms <= tx.nowMs)
      .map((message) => ({ threadID: message.thread_id, seq: message.seq })),
    ...forUser.flatMap((held) =>
      held.work.messageSeq === null ? [] : [{ threadID: held.threadID, seq: held.work.messageSeq }],
    ),
  ].toSorted((left, right) => left.seq - right.seq);

  const nextID = pickNextThreadID(
    [
      ...cut.map((thread) => thread.thread_id),
      ...forUser.flatMap((held) => (held.work.isTurnDue ? [held.threadID] : [])),
      ...ready.map((message) => message.threadID),
    ],
    failed,
  );

  const dueAtMs = [
    ...free.map((thread) => thread.next_at_ms).filter((atMs) => atMs !== null),
    ...waking.map((message) => message.wakes_at_ms).filter((atMs) => atMs > tx.nowMs),
    ...forUser.map((held) => held.work.nextAtMs).filter((atMs) => atMs !== null),
  ];

  return {
    thread: nextID === null ? null : await readThreadRow(tx, nextID),
    nextAtMs: dueAtMs.length === 0 ? null : Math.min(...dueAtMs),
  };
}
