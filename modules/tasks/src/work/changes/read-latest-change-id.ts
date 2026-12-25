import type { ReadTx } from '@heynixie/kernel';
import type { TasksScope } from '../../types.ts';

export async function readLatestChangeID(
  tx: Pick<ReadTx<TasksScope>, 'db'>,
  taskID: string,
): Promise<string | null> {
  const latest = await tx.db
    .selectFrom('tasks_changes')
    .select('change_id')
    .where('task_id', '=', taskID)
    .orderBy('seq', 'desc')
    .limit(1)
    .executeTakeFirst();

  return latest?.change_id ?? null;
}
