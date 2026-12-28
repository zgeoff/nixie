import type { ReadTx } from '@heynixie/kernel';
import { collectThreadSubjects } from '../state/collect-thread-subjects.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import type { ThreadRow } from '../state/read-thread-row.ts';
import type { ThreadsScope } from '../types.ts';
import { pickNextThreadID } from './pick-next-thread-id.ts';
import { pickStepScope } from './pick-step-scope.ts';
import type { RunsWhileHeld } from './pick-step-scope.ts';

export interface NextThread {
  readonly thread: ThreadRow | null;

  // When a thread that asked to look again, or a message with a time, is next due, or null.
  readonly nextAtMs: number | null;
}

// The feature whose threads are listed, and what goes on of them in a pause of all of nixie.
interface ListedRunner {
  readonly feature: string;
  readonly runsWhileHeld: RunsWhileHeld;

  // Null for a slot that steps any thread. A slot kept for the user passes the threads whose latest
  // turn took a message of theirs.
  readonly userTurns: ReadonlySet<string> | null;
}

// The open thread of the feature to step now: one cut mid-step, interrupted or due, then the one whose
// waking message waited longest, and one whose last step failed after all the others. A slot kept for
// the user finds only their waiting messages and their unfinished turns.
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
      'is_turn_open',
      'is_turn_full',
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

    // A hold keeps a turn from going on, and never from ending when you interrupt it.
    if (thread.is_interrupted === 1 || pickStepScope(state.held, runner.runsWhileHeld) === 'any') {
      free.push(thread);
    }
  }

  // A forget takes away a message's wake. A run that was opened to read it still needs a step, or it
  // would never end.
  const working = free.flatMap((thread) => (thread.run_id === null ? [] : [thread.thread_id]));

  // The threads whose turn this slot may go on with.
  const own = free.filter((thread) => isSlotTurn(thread, runner.userTurns));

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
            runner.userTurns === null
              ? eb.or([
                  eb('wakes', '=', 1),
                  eb.and([eb('is_forgotten', '=', 1), eb('thread_id', 'in', working)]),
                ])
              : eb.and([eb('wakes', '=', 1), eb('from_kind', '=', 'user')]),
          )
          .groupBy('thread_id')
          .orderBy('seq')
          .execute();

  const cut = own.filter(
    (thread) =>
      thread.is_stepping === 1 ||
      thread.is_interrupted === 1 ||
      (thread.next_at_ms !== null && thread.next_at_ms <= tx.nowMs),
  );

  const ready = waking.filter((message) => message.wakes_at_ms <= tx.nowMs);

  const nextID = pickNextThreadID(
    [...cut.map((thread) => thread.thread_id), ...ready.map((message) => message.thread_id)],
    failed,
  );

  const dueAtMs = [
    ...own.map((thread) => thread.next_at_ms).filter((atMs) => atMs !== null),
    ...waking.map((message) => message.wakes_at_ms).filter((atMs) => atMs > tx.nowMs),
  ];

  return {
    thread: nextID === null ? null : await readThreadRow(tx, nextID),
    nextAtMs: dueAtMs.length === 0 ? null : Math.min(...dueAtMs),
  };
}

interface TurnFacts {
  readonly thread_id: string;
  readonly is_stepping: number;
  readonly is_turn_open: number;
}

// A set can keep a thread past its turn's end, so the turn has to be unfinished too.
function isSlotTurn(thread: TurnFacts, userTurns: ReadonlySet<string> | null): boolean {
  if (userTurns === null) {
    return true;
  }

  const isUnfinished = thread.is_stepping === 1 || thread.is_turn_open === 1;

  return isUnfinished && userTurns.has(thread.thread_id);
}
