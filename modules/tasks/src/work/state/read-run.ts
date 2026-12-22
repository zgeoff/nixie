import type { ReadTx } from '@heynixie/kernel';
import type { TaskRunRow, TasksScope } from '../../types.ts';

export async function readRun(
  tx: Pick<ReadTx<TasksScope>, 'db'>,
  runID: string,
): Promise<TaskRunRow | null> {
  const row = await tx.db
    .selectFrom('tasks_runs')
    .selectAll()
    .where('run_id', '=', runID)
    .executeTakeFirst();

  return row ?? null;
}
