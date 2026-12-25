import type { TaskItemRow } from '../../types.ts';

// How many of the counted actions are each task's own. An action's cause names its task and each task
// above it, so a count of a task holds those of every task below it.
export function pickOwnCounts(
  counts: ReadonlyMap<string, number>,
  started: readonly Pick<TaskItemRow, 'started_by' | 'task_id'>[],
): ReadonlyMap<string, number> {
  const own = new Map(counts);

  for (const task of started) {
    const count = counts.get(task.task_id) ?? 0;
    const starterID = task.started_by;

    if (starterID !== null && count > 0) {
      own.set(starterID, (own.get(starterID) ?? 0) - count);
    }
  }

  return own;
}
