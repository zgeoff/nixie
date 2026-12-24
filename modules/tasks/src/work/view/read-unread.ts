import { field } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { CONVERSATION_ID, TASK_SUBJECT_TYPE } from '../../constants.ts';
import { toSubjectID } from '../../to-subject-id.ts';
import type { TaskKeptRow, TasksScope } from '../../types.ts';
import { readKeptMessages } from '../messages/read-kept-messages.ts';

export const unreadMessage = z.object({
  messageID: z.string(),

  // user, conversation, or the ID of the task that sent it.
  from: z.union([z.enum(['user', CONVERSATION_ID]), field.id(TASK_SUBJECT_TYPE)]),

  // null once forgotten.
  text: field.outsideText().nullable(),
  atMs: field.time(),
});

type UnreadMessage = z.infer<typeof unreadMessage>;

// What a one-off between its starts was sent, the oldest first. It is in no thread until the next start.
export async function readUnread(
  tx: ReadTx<TasksScope>,
  taskID: string,
): Promise<readonly UnreadMessage[]> {
  const kept = await readKeptMessages(tx, taskID);

  return kept.map((message) => ({
    messageID: message.row.event_id,
    from: pickSender(message.row),
    text: message.words?.text ?? null,
    atMs: message.row.at_ms,
  }));
}

function pickSender(row: TaskKeptRow): UnreadMessage['from'] {
  if (row.from_task_id !== null) {
    return toSubjectID(row.from_task_id, TASK_SUBJECT_TYPE);
  }

  return row.sent_by === 'user' ? 'user' : CONVERSATION_ID;
}
