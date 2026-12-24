import type { ReadTx } from '@heynixie/kernel';
import { RUN_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TasksScope } from '../../types.ts';
import { pickActionNames } from '../choice/pick-action-names.ts';
import { pickGivenOperations } from '../choice/pick-given-operations.ts';
import { readTaskTools } from '../read-task-tools.ts';
import { readTaskName } from '../state/read-task-name.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskGrant, TaskParts } from '../types.ts';

// What rules for the task would cover, or null for no such task or one that has ended.
export async function readTaskGrant(
  tx: ReadTx<TasksScope>,
  parts: Pick<TaskParts, 'options' | 'waits'>,
  taskID: string,
): Promise<TaskGrant | null> {
  const task = await readTask(tx, taskID);

  if (task?.state !== 'open') {
    return null;
  }

  const actions = pickActionNames(task.definition);

  const wait = await parts.waits.read(tx.wired, taskID);

  return {
    name: await readTaskName(tx, task),
    task: { type: TASK_SUBJECT_TYPE, id: taskID },
    runType: RUN_SUBJECT_TYPE,
    operations: actions === null ? [] : pickGivenOperations(readTaskTools(parts), actions),
    runsAgain: task.is_ongoing === 1 || (wait !== null && !wait.comesOnce),
  };
}
