import type { ReadTx } from '@heynixie/kernel';
import type { TasksScope } from '../../types.ts';
import type { TaskItem } from '../types.ts';
import { toTaskItem } from './to-task-item.ts';

export async function readTask(
  tx: Pick<ReadTx<TasksScope>, 'db'>,
  taskID: string,
): Promise<TaskItem | null> {
  const row = await tx.db
    .selectFrom('tasks_tasks')
    .selectAll()
    .where('task_id', '=', taskID)
    .executeTakeFirst();

  return row === undefined ? null : toTaskItem(row);
}
