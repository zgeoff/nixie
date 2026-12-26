import type { ReadTx } from '@heynixie/kernel';
import type { TasksScope } from '../../types.ts';
import type { TaskItem } from '../types.ts';
import { parseDefinition } from './parse-definition.ts';
import { readTask } from './read-task.ts';
import { toTaskID } from './to-task-id.ts';

// The task that a thread works for, with what the thread works by: a run of a one-off keeps what the
// task had as it opened, so a change waits for the next start.
export async function readThreadTask(
  tx: Pick<ReadTx<TasksScope>, 'db'>,
  threadID: string,
): Promise<TaskItem | null> {
  const task = await readTask(tx, toTaskID(threadID));

  if (task === null || task.is_ongoing === 1) {
    return task;
  }

  const run = await tx.db
    .selectFrom('tasks_runs')
    .select(['definition_event_id', 'definition'])
    .where('thread_id', '=', threadID)
    .executeTakeFirst();

  return run === undefined
    ? task
    : {
        ...task,
        definition_event_id: run.definition_event_id,
        definition: parseDefinition(run.definition),
      };
}
