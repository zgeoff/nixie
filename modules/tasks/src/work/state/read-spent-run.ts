import type { ReadTx } from '@heynixie/kernel';
import { RUN_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TaskRunRow, TasksScope } from '../../types.ts';
import type { TaskParts } from '../types.ts';
import { readIdleRun } from './read-idle-run.ts';
import { readTask } from './read-task.ts';

// The run of a one-off that nothing can wake any more, or null, because its last wait lapsed or was
// stopped after its turn. One that is paused, or that an action still works for, isn't spent yet. Nor is
// one with an unread answer past the limit on wakes, which its page asks the user to let it read.
export async function readSpentRun(
  tx: ReadTx<TasksScope>,
  parts: Pick<TaskParts, 'work'>,
  taskID: string,
): Promise<TaskRunRow | null> {
  const task = await readTask(tx, taskID);

  const run = task?.state === 'open' ? await readIdleRun(tx, parts, task) : null;

  if (run === null || run.has_unheard === 1) {
    return null;
  }

  const waits = await parts.work.countWaits(tx.wired, run.thread_id);

  if (waits > 0) {
    return null;
  }

  const actions = await tx.readOpenActionCounts(RUN_SUBJECT_TYPE);

  if ((actions.get(run.run_id) ?? 0) > 0) {
    return null;
  }

  const state = await tx.readCauseState([
    { type: TASK_SUBJECT_TYPE, id: taskID },
    { type: RUN_SUBJECT_TYPE, id: run.run_id },
  ]);

  return state.held === null ? run : null;
}
