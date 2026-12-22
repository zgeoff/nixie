import type { DescriptionField, ReadTx } from '@heynixie/kernel';
import type { TasksScope } from '../../types.ts';
import { readTaskName } from '../state/read-task-name.ts';
import { readTask } from '../state/read-task.ts';

// The task's name, for a question that names the task.
export async function readNameFields(
  tx: ReadTx<TasksScope>,
  taskID: string,
): Promise<DescriptionField[]> {
  const task = await readTask(tx, taskID);

  const value = task === null ? taskID : await readTaskName(tx, task);

  return [{ label: 'Task', value }];
}
