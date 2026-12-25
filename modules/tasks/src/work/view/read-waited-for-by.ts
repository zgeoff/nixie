import type { ReadTx } from '@heynixie/kernel';
import type { TasksScope } from '../../types.ts';
import type { TaskItem } from '../types.ts';
import { readNamedView } from './read-named-view.ts';
import type { TaskView } from './task-view.ts';

// The tasks that asked this one and wait for its answer.
export async function readWaitedForBy(
  tx: ReadTx<TasksScope>,
  task: Pick<TaskItem, 'task_id'>,
): Promise<TaskView['waitedForBy']> {
  const asks = await tx.db
    .selectFrom('tasks_asks')
    .select('task_id')
    .where('asked', '=', task.task_id)
    .orderBy('since_ms')
    .execute();

  const named: TaskView['waitedForBy'] = [];

  for (const id of new Set(asks.map((ask) => ask.task_id))) {
    const view = await readNamedView(tx, id);

    if (view !== null) {
      named.push(view);
    }
  }

  return named;
}
