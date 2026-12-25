import type { ReadTx } from '@heynixie/kernel';
import type { TaskAskRow, TasksScope } from '../../types.ts';

// The open questions that others asked a task, the oldest first.
export function readAsksOf(
  tx: Pick<ReadTx<TasksScope>, 'db'>,
  taskID: string,
): Promise<TaskAskRow[]> {
  return tx.db
    .selectFrom('tasks_asks')
    .selectAll()
    .where('asked', '=', taskID)
    .orderBy('since_ms')
    .orderBy('run_id')
    .execute();
}
