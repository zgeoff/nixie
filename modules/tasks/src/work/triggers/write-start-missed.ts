import type { WriteTx } from '@heynixie/kernel';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TasksScope } from '../../types.ts';
import { TASK_KINDS } from '../constants.ts';
import { pickToldThreadID } from '../state/pick-told-thread-id.ts';
import { readTaskName } from '../state/read-task-name.ts';
import type { TaskItem, TaskParts } from '../types.ts';

// Tells the conversation that an ongoing task's only start time went by while it was held, and keeps
// why for the task's page. A message that waits to wake the task starts it anyway.
export async function writeStartMissed(
  tx: WriteTx<TasksScope>,
  parts: Pick<TaskParts, 'messages' | 'options' | 'work'>,
  task: TaskItem,
): Promise<void> {
  const waiting =
    task.thread_id === null ? 0 : await parts.work.readWaiting(tx.wired, task.thread_id);

  if (waiting > 0) {
    return;
  }

  const subject = { type: TASK_SUBJECT_TYPE, id: task.task_id } as const;

  const kept = await tx.append({
    kind: TASK_KINDS.waitBroken,
    subject,
    clear: { reason: 'held' },
  });

  await parts.messages.deliver(tx.wired, parts.options.threadID, 'startMissed', {
    key: `start-missed/${kept.eventID}`,
    value: { name: await readTaskName(tx, task) },
    copies: [subject],
    wake: true,
    about: pickToldThreadID(task, null),
  });
}
