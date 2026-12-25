import type { WriteTx } from '@heynixie/kernel';
import type { TasksScope } from '../../types.ts';
import { readOpenRuns } from '../state/read-open-runs.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskParts } from '../types.ts';
import { probeCovered } from './probe-covered.ts';
import { writeFirstCard } from './write-first-card.ts';

// Gives a task a card of its own once no yes to a task above it covers it, then looks at each task that
// it started. A run that is open keeps the cover it began with.
export async function writeCoverChecked(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  taskID: string,
): Promise<void> {
  const task = await readTask(tx, taskID);

  if (task?.state === 'open' && task.card === 'covered') {
    const runs = await readOpenRuns(tx, taskID);
    const isCovered = await probeCovered(tx, task);

    if (runs.length > 0 || isCovered) {
      return;
    }

    await writeFirstCard(tx, parts, task);
  }

  const started = await tx.db
    .selectFrom('tasks_tasks')
    .select('task_id')
    .where('started_by', '=', taskID)
    .where('state', '=', 'open')
    .where('card', '=', 'covered')
    .execute();

  for (const one of started) {
    await writeCoverChecked(tx, parts, one.task_id);
  }
}
