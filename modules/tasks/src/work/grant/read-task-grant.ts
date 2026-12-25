import type { ReadTx } from '@heynixie/kernel';
import type { TasksScope } from '../../types.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskGrant, TaskItem, TaskParts } from '../types.ts';
import { pickMergedDefinition } from './pick-merged-definition.ts';
import { readDefinedGrant } from './read-defined-grant.ts';
import { readPendingChange } from './read-pending-change.ts';

// What the card of a task asks for: the change that waits, or else all that the task has. null for no
// such task or one that has ended.
export async function readTaskGrant(
  tx: ReadTx<TasksScope>,
  parts: Pick<TaskParts, 'options'>,
  taskID: string,
): Promise<TaskGrant | null> {
  const task = await readTask(tx, taskID);

  return task?.state === 'open' ? readOpenGrant(tx, parts, task) : null;
}

export async function readOpenGrant(
  tx: ReadTx<TasksScope>,
  parts: Pick<TaskParts, 'options'>,
  task: TaskItem,
): Promise<TaskGrant> {
  const pending = await readPendingChange(tx, task.task_id);

  return pending === null
    ? readDefinedGrant(tx, parts, task, { definition: task.definition, agreed: null })
    : readDefinedGrant(tx, parts, task, {
        definition: pickMergedDefinition(task.definition, pending),
        agreed: task.definition,
      });
}
