import type { WriteTx } from '@heynixie/kernel';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TasksScope } from '../../types.ts';
import type { TaskItem, TaskParts } from '../types.ts';

// Opens a thread that works for a task. Its cause names the task, so a rule, a pause or a hold of the
// task holds the thread too.
export async function writeThreadOpened(
  tx: WriteTx<TasksScope>,
  parts: Pick<TaskParts, 'options' | 'work'>,
  task: Pick<TaskItem, 'task_id'>,
  threadID: string,
): Promise<void> {
  await parts.work.open(tx.wired, {
    id: threadID,
    cause: [{ type: TASK_SUBJECT_TYPE, id: task.task_id }],
    startedBy: parts.options.threadID,
  });
}
