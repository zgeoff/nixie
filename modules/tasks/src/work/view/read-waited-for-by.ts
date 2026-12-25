import type { ReadTx } from '@heynixie/kernel';
import type { TasksScope } from '../../types.ts';
import { readAwaited } from '../started/read-awaited.ts';
import type { TaskItem } from '../types.ts';
import { readNamedView } from './read-named-view.ts';
import type { TaskView } from './task-view.ts';

// The tasks that wait for this one: each that asked it, and the one that started it and waits for its
// report.
export async function readWaitedForBy(
  tx: ReadTx<TasksScope>,
  task: Pick<TaskItem, 'started_by' | 'task_id'>,
): Promise<TaskView['waitedForBy']> {
  const asks = await tx.db
    .selectFrom('tasks_asks')
    .select('task_id')
    .where('asked', '=', task.task_id)
    .orderBy('since_ms')
    .execute();

  const awaited = task.started_by === null ? [] : await readAwaited(tx, task.started_by);
  const isAwaited = awaited.some((one) => one.task.task_id === task.task_id);

  const waiting = new Set([
    ...asks.map((ask) => ask.task_id),
    ...(isAwaited && task.started_by !== null ? [task.started_by] : []),
  ]);

  const named: TaskView['waitedForBy'] = [];

  for (const id of waiting) {
    const view = await readNamedView(tx, id);

    if (view !== null) {
      named.push(view);
    }
  }

  return named;
}
