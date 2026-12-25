import type { ReadTx } from '@heynixie/kernel';
import type { TasksScope } from '../../types.ts';

// The task that started this one, and each task above that, the nearest first.
export async function readAncestorIDs(
  tx: Pick<ReadTx<TasksScope>, 'db'>,
  taskID: string,
): Promise<readonly string[]> {
  const rows = await tx.db
    .selectFrom('tasks_ancestors')
    .select('ancestor_id')
    .where('task_id', '=', taskID)
    .orderBy('depth')
    .execute();

  return rows.map((row) => row.ancestor_id);
}
