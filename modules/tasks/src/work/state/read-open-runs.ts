import type { ReadTx } from '@heynixie/kernel';
import type { TaskRunRow, TasksScope } from '../../types.ts';

// The task's runs that still work, the newest first.
export function readOpenRuns(
  tx: Pick<ReadTx<TasksScope>, 'db'>,
  taskID: string,
): Promise<TaskRunRow[]> {
  return tx.db
    .selectFrom('tasks_runs')
    .selectAll()
    .where('task_id', '=', taskID)
    .where('state', '=', 'open')
    .orderBy('opened_seq', 'desc')
    .execute();
}
