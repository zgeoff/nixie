import { readActionWaits } from '@heynixie/actions';
import type { JSONObject } from '@heynixie/log/records';
import type { TasksContext, TasksTables } from '@heynixie/tasks/task';
import { isFinishedState } from '@heynixie/tasks/task';
import { spawnToolNames } from '../connector/spawn-tool-names';

// A coding task can wait for approval of its spawn even after the start call succeeded.
export async function readStartStates(
  context: Pick<TasksContext, 'log'>,
  taskIDs: readonly string[],
): Promise<ReadonlyMap<string, JSONObject>> {
  if (taskIDs.length === 0) {
    return new Map();
  }

  const tasks = await context.log.writer.db
    .$extendTables<TasksTables>()
    .selectFrom('tasks')
    .select(['task_id', 'state'])
    .where('task_id', 'in', taskIDs)
    .execute();

  const active = tasks.filter((task) => !isFinishedState(task.state)).map((task) => task.task_id);

  const waits = await readActionWaits(context, active, spawnToolNames);

  const starts = new Map<string, JSONObject>();

  for (const wait of waits) {
    if (wait.status !== 'cancelled' && wait.proposalID !== null) {
      starts.set(wait.taskID, { state: 'awaiting_approval', proposalID: wait.proposalID });
    } else {
      const state = wait.status === 'pending' || wait.status === 'done' ? 'starting' : wait.status;

      starts.set(wait.taskID, { state });
    }
  }

  return starts;
}
