import type { DeliveryItem, Received } from '@heynixie/agent';
import type { WriteTx } from '@heynixie/kernel';
import { TASK_SUBJECT_TYPE } from '../constants.ts';
import { readTaskRow } from '../state/read-task-row.ts';
import type { TasksScope } from '../types.ts';

export interface DeliveredItem {
  readonly sender: string;
  readonly taskID: string;
  readonly item: DeliveryItem;
}

// Another feature's item for a task's thread, such as the late outcome of a call the task made. A
// running task reads it and wakes for it, a job's task between runs reads it in its next run, and
// an ended task reads nothing, so its sender keeps it. A repeat of the key delivers nothing new.
export async function writeDeliveredItem(
  tx: WriteTx<TasksScope>,
  delivered: DeliveredItem,
): Promise<Received> {
  const repeat = await tx.db
    .selectFrom('tasks_messages')
    .select('message_id')
    .where('to_task', '=', delivered.taskID)
    .where('sender', '=', delivered.sender)
    .where('delivery_key', '=', delivered.item.key)
    .executeTakeFirst();

  if (repeat !== undefined) {
    return { kind: 'accepted', receipt: repeat.message_id };
  }

  const row = await readTaskRow(tx, delivered.taskID);

  if (row === null || !['running', 'limited', 'idle'].includes(row.state)) {
    return { kind: 'wait', reason: 'the task has ended, so it reads nothing more' };
  }

  const event = await tx.append({
    kind: 'tasks.delivered',
    subject: { type: TASK_SUBJECT_TYPE, id: delivered.taskID },
    references: [{ role: 'copies', target: delivered.item.source }],
    clear: {
      key: delivered.item.key,
      sender: delivered.sender,
      source: { ...delivered.item.source },
      state: row.state === 'idle' ? 'next-run' : 'sent',
    },
    payload: { text: delivered.item.text },
  });

  return { kind: 'accepted', receipt: event.eventID };
}
