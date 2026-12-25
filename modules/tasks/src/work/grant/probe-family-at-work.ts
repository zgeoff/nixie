import type { ReadTx } from '@heynixie/kernel';
import type { TasksScope } from '../../types.ts';

// Whether a run is open of the task or of any task below it, however deep.
export async function probeFamilyAtWork(
  tx: Pick<ReadTx<TasksScope>, 'db'>,
  taskID: string,
): Promise<boolean> {
  const open = await tx.db
    .selectFrom('tasks_runs')
    .select('run_id')
    .where('state', '=', 'open')
    .where((eb) =>
      eb.or([
        eb('task_id', '=', taskID),
        eb(
          'task_id',
          'in',
          eb.selectFrom('tasks_ancestors').select('task_id').where('ancestor_id', '=', taskID),
        ),
      ]),
    )
    .limit(1)
    .executeTakeFirst();

  return open !== undefined;
}
