import type { TasksContext } from '@heynixie/tasks/task';
import { readStartedTaskIDs, readTaskSetup } from '@heynixie/tasks/task';
import type { SessionCleanupCause } from '../types';
import { pickCleanedTaskIDs } from './pick-cleaned-task-ids';

export async function readCleanedTaskIDs(
  context: TasksContext,
  cause: SessionCleanupCause,
): Promise<readonly string[]> {
  if ('connectionID' in cause || 'textID' in cause) {
    return [];
  }

  const open = await readStartedTaskIDs(context, { end: 'open' });

  const candidates = await Promise.all(
    open.map(async (taskID) => ({ taskID, setup: await readTaskSetup(context, taskID) })),
  );

  return pickCleanedTaskIDs(candidates, 'recordSequence' in cause, 'noteID' in cause);
}
