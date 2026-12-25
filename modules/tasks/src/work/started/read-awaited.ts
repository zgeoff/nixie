import type { ReadTx } from '@heynixie/kernel';
import type { TaskRunRow, TasksScope } from '../../types.ts';
import { toTaskItem } from '../state/to-task-item.ts';
import type { TaskItem } from '../types.ts';

export interface AwaitedTask {
  readonly task: TaskItem;
  readonly run: TaskRunRow;
}

// The tasks that a task started and whose reports it waits for: each works, its report wakes, and no
// message between the two failed to wake its reader.
export async function readAwaited(
  tx: Pick<ReadTx<TasksScope>, 'db'>,
  taskID: string,
): Promise<readonly AwaitedTask[]> {
  const runs = await tx.db
    .selectFrom('tasks_runs')
    .selectAll()
    .where('state', '=', 'open')
    .where('is_unawaited', '=', 0)
    .where('task_id', 'in', (eb) =>
      eb
        .selectFrom('tasks_tasks')
        .select('task_id')
        .where('started_by', '=', taskID)
        .where('state', '=', 'open'),
    )
    .orderBy('opened_seq')
    .execute();

  const tasks = await tx.db
    .selectFrom('tasks_tasks')
    .selectAll()
    .where('started_by', '=', taskID)
    .execute();

  return tasks
    .map((row) => toTaskItem(row))
    .filter((task) => task.definition.report === 'wake')
    .flatMap((task) =>
      runs.filter((run) => run.task_id === task.task_id).map((run) => ({ task, run })),
    );
}
