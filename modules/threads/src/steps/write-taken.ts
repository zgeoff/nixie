import type { WriteTx } from '@heynixie/kernel';
import { THREAD_KINDS, THREAD_SUBJECT_TYPE } from '../constants.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import type { Message, ThreadsScope } from '../types.ts';

export interface Taking {
  readonly threadID: string;
  readonly messages: readonly Message[];
}

// Marks messages as read. It leaves the count of wakes in a row alone, which the step fixed as it
// began. From here until the step ends, a restart runs the thread again.
export async function writeTaken(tx: WriteTx<ThreadsScope>, taking: Taking): Promise<void> {
  const threadID = taking.threadID;
  const messageIDs = taking.messages.map((message) => message.id);

  if (messageIDs.length === 0) {
    return;
  }

  const thread = await readThreadRow(tx, threadID);

  const rows = await tx.db
    .selectFrom('threads_messages')
    .select(['message_id', 'state', 'is_forgotten'])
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
}
