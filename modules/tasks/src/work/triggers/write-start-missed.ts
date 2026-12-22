import type { WriteTx } from '@heynixie/kernel';
import { CONVERSATION_ID, TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TaskItemRow, TasksScope } from '../../types.ts';
import { TASK_KINDS } from '../constants.ts';
import { readTaskName } from '../state/read-task-name.ts';
import { toTaskThreadID } from '../state/to-task-thread-id.ts';
import type { TaskParts } from '../types.ts';

// Tells the conversation that an ongoing task's only start time went by while it was held, and keeps
// why for the task's page. A message that waits to wake the task starts it anyway.
export async function writeStartMissed(
  tx: WriteTx<TasksScope>,
  parts: Pick<TaskParts, 'messages' | 'work'>,
  task: TaskItemRow,
): Promise<void> {
  const waiting = await parts.work.readWaiting(tx.wired, toTaskThreadID(task.task_id, null));

  if (waiting > 0) {
    return;
  }

  const subject = { type: TASK_SUBJECT_TYPE, id: task.task_id } as const;

  const kept = await tx.append({
    kind: TASK_KINDS.waitBroken,
    subject,
    clear: { reason: 'held' },
  });

  await parts.messages.deliver(tx.wired, CONVERSATION_ID, 'startMissed', {
    key: `start-missed/${kept.eventID}`,
    value: { name: await readTaskName(tx, task) },
    copies: [subject],
    wake: true,
  });
}
