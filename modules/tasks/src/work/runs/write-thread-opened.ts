import type { WriteTx } from '@heynixie/kernel';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TasksScope } from '../../types.ts';
import type { TaskItem, TaskParts } from '../types.ts';

export async function writeThreadOpened(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: Pick<TaskItem, 'task_id'>,
  threadID: string,
): Promise<void> {
  await parts.work.open(tx.wired, {
    id: threadID,
    cause: [{ type: TASK_SUBJECT_TYPE, id: task.task_id }],
    startedBy: parts.options.threadID,
  });
}
