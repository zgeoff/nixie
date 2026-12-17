import type { ReadTx } from '@heynixie/kernel';
import type { JobRow, TasksScope } from '../types.ts';

export async function readJobRow(tx: ReadTx<TasksScope>, jobID: string): Promise<JobRow | null> {
  const row = await tx.db
    .selectFrom('tasks_jobs')
    .selectAll()
    .where('job_id', '=', jobID)
    .executeTakeFirst();

  return row ?? null;
}
