import { field } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import { toSubjectID } from '../../to-subject-id.ts';
import type { TasksScope } from '../../types.ts';
import { readKeptMessages } from '../messages/read-kept-messages.ts';

export const unreadMessage = z.object({
  messageID: z.string(),

  from: z.enum(['user', 'conversation', 'task']),

  // The task that sent it, or null for one from the user or the conversation.
  taskID: field.id(TASK_SUBJECT_TYPE).nullable(),

  // null once forgotten.
  text: field.outsideText().nullable(),
  atMs: field.time(),
});

type UnreadMessage = z.infer<typeof unreadMessage>;

// Only the conversation and the tasks write from a thread.
const SENDERS = { user: 'user', thread: 'conversation', task: 'task' } as const;

// What a one-off between its starts was sent, the oldest first. It is in no thread until the next start.
export async function readUnread(
  tx: ReadTx<TasksScope>,
  taskID: string,
): Promise<readonly UnreadMessage[]> {
  const kept = await readKeptMessages(tx, taskID);

  return kept.map((message) => ({
    messageID: message.row.event_id,
    from: SENDERS[message.row.sent_by],
    taskID:
      message.row.from_task_id === null
        ? null
        : toSubjectID(message.row.from_task_id, TASK_SUBJECT_TYPE),
    text: message.words?.text ?? null,
    atMs: message.row.at_ms,
  }));
}
