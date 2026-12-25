import type { ReadTx } from '@heynixie/kernel';
import type { TasksScope } from '../../types.ts';

// When a trigger last started the task, or null for never. A start that tasks let go opened no run, so
// what happened meanwhile isn't missed.
export async function readEarlierStartMs(
  tx: Pick<ReadTx<TasksScope>, 'db'>,
  taskID: string,
): Promise<number | null> {
  const earlier = await tx.db
    .selectFrom('tasks_runs')
    .select('opened_at_ms')
    .where('task_id', '=', taskID)
    .where('started_on', 'is not', null)
    .orderBy('opened_seq', 'desc')
    .limit(1)
    .executeTakeFirst();

  return earlier?.opened_at_ms ?? null;
}
