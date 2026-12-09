import type { TasksContext } from '@heynixie/tasks/task';
import { readStartedTaskIDs } from '@heynixie/tasks/task';
import { removeEndedTaskKeys } from './remove-ended-task-keys';

// Removes the transcript keys of every ended task. The sweep of ended tasks finds a task through its
// sandbox, so a restart that removes the sandbox first would leave the keys. The server runs this
// at start, before the restart sweep. A task whose keys are gone costs one read of its thread.
export async function removeEndedTasksKeys(
  context: Pick<TasksContext, 'log' | 'definitions'>,
): Promise<void> {
  for (const taskID of await readStartedTaskIDs(context, { end: 'ended' })) {
    await removeEndedTaskKeys(context, taskID);
  }
}
