import type { ReadTx } from '@heynixie/kernel';
import type { TaskItemRow, TasksScope } from '../../types.ts';

export async function readTask(
  tx: Pick<ReadTx<TasksScope>, 'db'>,
  taskID: string,
): Promise<TaskItemRow | null> {
  const row = await tx.db
    .selectFrom('tasks_tasks')
    .selectAll()
    .where('task_id', '=', taskID)
    .executeTakeFirst();

  return row ?? null;
}
