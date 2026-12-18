import type { WriteTx } from '@heynixie/kernel';
import { THREAD_KINDS, THREAD_SUBJECT_TYPE } from '../constants.ts';
import type { Message, ThreadsScope } from '../types.ts';

export interface Taking {
  readonly threadID: string;
  readonly messages: readonly Message[];

  // The count this step answers, or null before it took anything that woke it.
  readonly exchange: number | null;

  // The count the thread's last step left.
  readonly before: number;
}

// Marks messages as read, and returns the exchange count the step now answers. From here until the
// step ends, a restart runs the thread again.
export async function writeTaken(
  tx: WriteTx<ThreadsScope>,
  taking: Taking,
): Promise<number | null> {
  const threadID = taking.threadID;
  const messages = taking.messages;
  const exchange = taking.exchange;

  if (messages.length === 0) {
    return exchange;
  }

  const messageIDs = messages.map((message) => message.id);

  const rows = await tx.db
    .selectFrom('threads_messages')
    .select(['message_id', 'exchange', 'wakes', 'state'])
    .where('message_id', 'in', messageIDs)
    .where('thread_id', '=', threadID)
    .execute();

  // One dropped since it was read told of a result the step has from the call itself.
  const unread = rows.filter((row) => row.state === 'unread');
  const dropped = rows.filter((row) => row.state === 'dropped');

  if (unread.length + dropped.length !== messageIDs.length) {
    throw new Error(
      `a step of ${threadID} took a message that it has no right to, or took one twice`,
    );
  }

  const waking = unread.filter((row) => row.wakes === 1).map((row) => row.exchange);
  const counts = exchange === null ? waking : [exchange, ...waking];
  const next = counts.length === 0 ? null : Math.min(...counts);

  await tx.append({
    kind: THREAD_KINDS.taken,
    subject: { type: THREAD_SUBJECT_TYPE, id: threadID },
    clear: { messageIDs: unread.map((row) => row.message_id), exchange: next ?? taking.before },
  });

  return next;
}
