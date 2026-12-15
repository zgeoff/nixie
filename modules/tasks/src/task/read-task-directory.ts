import type { TaskMessaging, TaskProfile, TasksContext } from '../types';
import { readDefinitionTaskVersions } from './read-definition-task-versions';
import { readStartedBriefs, readStartedTasks } from './read-task-briefs';

export interface TaskDirectoryQuery {
  // reads only these tasks
  readonly taskIDs?: readonly string[];
}

export async function readTaskDirectory<Messaging extends Pick<TaskMessaging, 'directory'>>(
  context: Pick<TasksContext, 'log' | 'readDefinitionVersion'>,
  messaging: Messaging,
  query: TaskDirectoryQuery = {},
): Promise<Messaging> {
  const versions = await readDefinitionTaskVersions(context, {
    isInForceOnly: true,
    ...(query.taskIDs === undefined ? {} : { taskIDs: query.taskIDs }),
  });

  const definitions = versions.map((entry): TaskProfile => ({
    taskID: entry.taskID,
    name: entry.version.name,
    brief: entry.version.brief,
    wakeable: entry.version.wakeable,
    speaker: entry.version.persona === 'default' ? 'persona_task' : 'plain_task',
  }));

  const tasks = await readStartedTasks(context, query.taskIDs);
  const briefs = await readStartedBriefs(context, tasks);

  const started = tasks.map((task): TaskProfile => {
    const erasable = task.created?.erasable;
    const name = erasable?.status === 'readable' ? erasable.fields['name'] : undefined;

    return {
      taskID: task.taskID,
      name: typeof name === 'string' ? name : task.taskID,
      brief: briefs.get(task.taskID)?.body ?? '',
      wakeable: true,
      speaker: task.payload?.options?.persona === 'default' ? 'persona_task' : 'plain_task',
    };
  });

  return { ...messaging, directory: [...messaging.directory, ...started, ...definitions] };
}
