import type { WriteTx } from '@heynixie/kernel';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TasksScope } from '../../types.ts';
import { readAncestorIDs } from '../grant/read-ancestor-ids.ts';
import type { TaskItem, TaskParts } from '../types.ts';

// Opens a thread that works for a task. Its cause names the task first and then each task above it, so a
// rule, a pause or a hold of one of those holds this one too.
export async function writeThreadOpened(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: Pick<TaskItem, 'task_id'>,
  threadID: string,
): Promise<void> {
  const above = await readAncestorIDs(tx, task.task_id);

  await parts.work.open(tx.wired, {
    id: threadID,
    cause: [task.task_id, ...above].map((id) => ({ type: TASK_SUBJECT_TYPE, id })),
    startedBy: parts.options.threadID,
  });
}
