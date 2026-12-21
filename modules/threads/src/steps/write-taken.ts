import type { WriteTx } from '@heynixie/kernel';
import { THREAD_KINDS, THREAD_SUBJECT_TYPE } from '../constants.ts';
import type { Message, ThreadsScope } from '../types.ts';
import { pickLowestWakesInRow } from './pick-lowest-wakes-in-row.ts';

export interface Taking {
  readonly threadID: string;
  readonly messages: readonly Message[];

  // The count of wakes in a row this step answers, or null before it took anything that woke it.
  readonly wakesInRow: number | null;

  // The count the thread's last step left, which a step that nothing new woke carries on.
  readonly before: number;
}

// Marks messages as read, and returns the count of wakes in a row the step now answers: the lowest
// of what woke it. From here until the step ends, a restart runs the thread again.
export async function writeTaken(
  tx: WriteTx<ThreadsScope>,
  taking: Taking,
): Promise<number | null> {
  const threadID = taking.threadID;
  const messageIDs = taking.messages.map((message) => message.id);

  if (messageIDs.length === 0) {
    return taking.wakesInRow;
  }

  const rows = await tx.db
    .selectFrom('threads_messages')
    .select(['message_id', 'state', 'wakes', 'wakes_at_ms', 'wakes_in_row'])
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

  // A timer taken before its time did not wake the step.
  const due = unread.filter((row) => row.wakes_at_ms <= tx.nowMs);
  const next = pickLowestWakesInRow(taking.wakesInRow, due);

  await tx.append({
    kind: THREAD_KINDS.taken,
    subject: { type: THREAD_SUBJECT_TYPE, id: threadID },
    clear: {
      messageIDs: unread.map((row) => row.message_id),
      wakesInRow: next ?? taking.before,
    },
  });

  return next;
}
