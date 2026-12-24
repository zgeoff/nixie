import type { ReadTx } from '@heynixie/kernel';
import type { ThreadRow } from '../state/read-thread-row.ts';
import type { ThreadsScope } from '../types.ts';

// What a pause leaves a thread to do for the user.
export interface UserWork {
  // The turn that a message of the user's opened, joined or waits behind may go on now.
  readonly isTurnDue: boolean;

  // The place in the log of the user's first message due that no step has taken, or null.
  readonly messageSeq: number | null;

  // When the turn, or a message of the user's with a time, is next due, or null.
  readonly nextAtMs: number | null;
}

export type TurnFacts = Pick<
  ThreadRow,
  | 'thread_id'
  | 'run_id'
  | 'is_stepping'
  | 'is_interrupted'
  | 'next_at_ms'
  | 'is_user_turn'
  | 'is_turn_full'
>;

// A forget takes away a message's wake, and the run that was opened to read it still needs a step.
export async function readUserWork(tx: ReadTx<ThreadsScope>, thread: TurnFacts): Promise<UserWork> {
  const rows = await tx.db
    .selectFrom('threads_messages')
    .select(['seq', 'wakes_at_ms'])
    .where('thread_id', '=', thread.thread_id)
    .where('state', '=', 'unread')
    .where('from_kind', '=', 'user')
    .where((eb) =>
      thread.run_id === null
        ? eb('wakes', '=', 1)
        : eb.or([eb('wakes', '=', 1), eb('is_forgotten', '=', 1)]),
    )
    .orderBy('seq')
    .execute();

  const isFull = thread.is_turn_full === 1;

  // A full turn waits for its own time alone. The user's message is read once it ends, so in a pause
  // it goes on for them whoever opened it.
  const unread = isFull ? [] : rows;
  const isForUser = thread.is_user_turn === 1 || (isFull && rows.length > 0);
  const turnAtMs = isForUser ? thread.next_at_ms : null;

  const nextAtMs = [
    ...(turnAtMs === null ? [] : [turnAtMs]),
    ...unread.map((message) => message.wakes_at_ms).filter((atMs) => atMs > tx.nowMs),
  ];

  return {
    isTurnDue:
      isForUser &&
      (thread.is_stepping === 1 ||
        thread.is_interrupted === 1 ||
        (turnAtMs !== null && turnAtMs <= tx.nowMs)),
    messageSeq: unread.find((message) => message.wakes_at_ms <= tx.nowMs)?.seq ?? null,
    nextAtMs: nextAtMs.length === 0 ? null : Math.min(...nextAtMs),
  };
}
