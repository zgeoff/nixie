import type { ReadTx } from '@heynixie/kernel';
import type { TaskAskRow, TasksScope } from '../../types.ts';

// The questions that a task's open run waits on, the oldest first.
export function readOwnAsks(
  tx: Pick<ReadTx<TasksScope>, 'db'>,
  taskID: string,
): Promise<TaskAskRow[]> {
  return tx.db
    .selectFrom('tasks_asks')
    .selectAll()
    .where('task_id', '=', taskID)
    .orderBy('since_ms')
    .orderBy('asked')
    .execute();
}
