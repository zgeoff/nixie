import type { ReadTx } from '@heynixie/kernel';
import type { TaskRow, TasksScope } from '../types.ts';

export async function readTaskRow(tx: ReadTx<TasksScope>, taskID: string): Promise<TaskRow | null> {
  const row = await tx.db
    .selectFrom('tasks_items')
    .selectAll()
    .where('task_id', '=', taskID)
    .executeTakeFirst();

  return row ?? null;
}
