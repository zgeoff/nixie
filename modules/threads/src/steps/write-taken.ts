import type { WriteTx } from '@heynixie/kernel';
import { THREAD_KINDS, THREAD_SUBJECT_TYPE } from '../constants.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import type { Message, ThreadsScope } from '../types.ts';
import { pickLowestWakesInRow } from './pick-lowest-wakes-in-row.ts';

export interface Taking {
  readonly threadID: string;
  readonly messages: readonly Message[];
}

// Marks messages as read, and keeps the message whose count of wakes in a row the step now answers:
// the lowest of what woke it. From here until the step ends, a restart runs the thread again.
export async function writeTaken(tx: WriteTx<ThreadsScope>, taking: Taking): Promise<void> {
  const threadID = taking.threadID;
  const messageIDs = taking.messages.map((message) => message.id);

  if (messageIDs.length === 0) {
    return;
  }

  const thread = await readThreadRow(tx, threadID);

  const rows = await tx.db
    .selectFrom('threads_messages')
    .select(['message_id', 'type', 'state', 'wakes', 'wakes_at_ms', 'wakes_in_row'])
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

  const current =
    thread.woken_by === null ? null : { type: thread.woken_by, wakes_in_row: thread.wakes_in_row };

  // A message that wakes nothing, or a timer taken before its time, did not wake the step.
  const waking = unread.filter((row) => row.wakes === 1 && row.wakes_at_ms <= tx.nowMs);
  const woken = pickLowestWakesInRow(current, waking);

  await tx.append({
    kind: THREAD_KINDS.taken,
    subject: { type: THREAD_SUBJECT_TYPE, id: threadID },
    clear: {
      messageIDs: unread.map((row) => row.message_id),

      // A step that nothing has woken yet carries the last step's count on.
      wakesInRow: woken?.wakes_in_row ?? thread.wakes_in_row,
      wokenBy: woken?.type ?? null,
    },
  });
}
