import type { WriteTx } from '@heynixie/kernel';
import { THREAD_KINDS, THREAD_SUBJECT_TYPE } from '../constants.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import type { Message, ThreadsScope } from '../types.ts';
import { pickInboxWaker } from './pick-inbox-waker.ts';

export interface Taking {
  readonly threadID: string;
  readonly messages: readonly Message[];
}

// Marks messages as read and updates the wake count for newly joined inbox input. From here
// until the step ends, a restart runs the thread again.
export async function writeTaken(tx: WriteTx<ThreadsScope>, taking: Taking): Promise<void> {
  const threadID = taking.threadID;
  const messageIDs = taking.messages.map((message) => message.id);

  if (messageIDs.length === 0) {
    return;
  }

  const thread = await readThreadRow(tx, threadID);

  const rows = await tx.db
    .selectFrom('threads_messages')
    .select([
      'message_id',
      'state',
      'is_forgotten',
      'wakes',
      'wake_chain',
      'type',
      'wakes_in_row',
      'from_kind',
    ])
    .where('message_id', 'in', messageIDs)
    .where('thread_id', '=', threadID)
    .orderBy('seq')
    .execute();

  // One dropped since it was read told of a result the step has from the call itself.
  const unread = rows.filter((row) => row.state === 'unread');
  const dropped = rows.filter((row) => row.state === 'dropped');

  if (thread === null || unread.length + dropped.length !== messageIDs.length) {
    throw new Error(
      `a step of ${threadID} took a message that it has no right to, or took one twice`,
    );
  }

  // A step can take an empty place to clear its queue. A message read before a concurrent
  // forget still has its value in the step's snapshot.
  const empty = new Set(
    taking.messages.filter((message) => message.value === null).map((message) => message.id),
  );

  const skipped = unread.flatMap((row) =>
    row.is_forgotten === 1 && empty.has(row.message_id) ? [row.message_id] : [],
  );

  await tx.append({
    kind: THREAD_KINDS.taken,
    subject: { type: THREAD_SUBJECT_TYPE, id: threadID },
    clear: {
      messageIDs: unread.map((row) => row.message_id),
      ...(skipped.length === 0 ? {} : { skipped }),
    },
  });

  const waking = unread.filter((row) => row.wakes === 1);

  const previous =
    thread.wakes_in_row_from === null
      ? undefined
      : await tx.db
          .selectFrom('threads_messages')
          .select(['message_id', 'wake_chain', 'type', 'wakes_in_row', 'from_kind'])
          .where('message_id', '=', thread.wakes_in_row_from)
          .executeTakeFirst();

  if (previous?.wake_chain !== 'peer' && !waking.some((row) => row.wake_chain === 'peer')) {
    return;
  }

  const woken = pickInboxWaker(previous ?? null, waking);

  if (woken !== null && woken.message_id !== previous?.message_id) {
    await tx.append({
      kind: THREAD_KINDS.stepWoken,
      subject: { type: THREAD_SUBJECT_TYPE, id: threadID },
      clear: { messageID: woken.message_id, type: woken.type, wakesInRow: woken.wakes_in_row },
    });
  }
}
