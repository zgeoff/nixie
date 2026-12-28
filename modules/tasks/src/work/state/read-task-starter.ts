import type { ReadTx } from '@heynixie/kernel';
import type { TasksScope } from '../../types.ts';
import type { TaskStarter } from '../types.ts';
import { toTaskStarter } from './to-task-starter.ts';

// What asked for a task, also for one that was forgotten. null for an unknown task.
export async function readTaskStarter(
  tx: Pick<ReadTx<TasksScope>, 'db'>,
  taskID: string,
  conversationID: string,
): Promise<TaskStarter | null> {
  const row = await tx.db
    .selectFrom('tasks_starters')
    .select(['started_by', 'started_in'])
    .where('task_id', '=', taskID)
    .executeTakeFirst();

  return row === undefined ? null : toTaskStarter(row, conversationID);
}
