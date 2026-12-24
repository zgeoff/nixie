import type { ReadTx } from '@heynixie/kernel';
import type { TasksScope } from '../../types.ts';
import type { TaskParts } from '../types.ts';
import type { PassedView } from './passed-view.ts';

interface PassedQuery {
  // null for every task.
  readonly taskID: string | null;
  readonly sinceMs: number;
  readonly limit: number;
}

export interface TaskPassed extends PassedView {
  readonly taskID: string;
}

// The times that came late or went by, the newest first: those that the triggers tell of each wait a task
// has had, and the starts that tasks let go, which their triggers count as fired.
export async function readPassed(
  tx: ReadTx<TasksScope>,
  parts: Pick<TaskParts, 'options'>,
  query: PassedQuery,
): Promise<readonly TaskPassed[]> {
  let skips = tx.db
    .selectFrom('tasks_skipped')
    .select(['task_id', 'at_ms', 'reason'])
    .where('at_ms', '>=', query.sinceMs)
    .orderBy('at_ms', 'desc')
    .limit(query.limit);

  // A wait of a task that ended earlier has no time since.
  let waits = tx.db
    .selectFrom('tasks_waits as wait')
    .innerJoin('tasks_tasks as task', 'task.task_id', 'wait.task_id')
    .select(['wait.wait_id', 'wait.task_id'])
    .where((eb) =>
      eb.or([eb('task.state', '=', 'open'), eb('task.ended_at_ms', '>=', query.sinceMs)]),
    );

  if (query.taskID !== null) {
    skips = skips.where('task_id', '=', query.taskID);
    waits = waits.where('wait.task_id', '=', query.taskID);
  }

  const skipped = await skips.execute();
  const known = await waits.execute();

  const passed: TaskPassed[] = skipped.map((skip) => ({
    taskID: skip.task_id,
    dueAtMs: skip.at_ms,
    cameAtMs: null,
    missed: 0,
    reason: skip.reason,
  }));

  for (const wait of known) {
    const times = await parts.options.readPassed?.(tx.wired, {
      waitID: wait.wait_id,
      sinceMs: query.sinceMs,
    });

    for (const time of times ?? []) {
      passed.push({
        taskID: wait.task_id,
        dueAtMs: time.dueAtMs,
        cameAtMs: time.cameAtMs,
        missed: time.missed,
        reason: time.reason,
      });
    }
  }

  return passed.toSorted((left, right) => right.dueAtMs - left.dueAtMs).slice(0, query.limit);
}
