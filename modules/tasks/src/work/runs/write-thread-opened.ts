import type { WriteTx } from '@heynixie/kernel';
import { CONVERSATION_ID, TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TaskItemRow, TasksScope } from '../../types.ts';
import { readTaskName } from '../state/read-task-name.ts';
import type { TaskParts } from '../types.ts';

export async function writeThreadOpened(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItemRow,
  threadID: string,
): Promise<void> {
  await parts.work.open(tx.wired, {
    id: threadID,
    name: await readTaskName(tx, task),
    cause: [{ type: TASK_SUBJECT_TYPE, id: task.task_id }],
    startedBy: CONVERSATION_ID,
  });
}
