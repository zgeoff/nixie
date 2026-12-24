import type { ReadTx } from '@heynixie/kernel';
import type { TasksScope } from '../../types.ts';
import type { TaskParts } from '../types.ts';
import { readTask } from './read-task.ts';
import { readThreadTask } from './read-thread-task.ts';
import { toTaskID } from './to-task-id.ts';

// The name of the model that a thread's run works on, or null for the usual one. A run of a one-off keeps
// the model it opened with. Once that name is gone it takes the one that the task has now, because it could
// otherwise wait for ever and block each later start.
export async function readRunModel(
  tx: ReadTx<TasksScope>,
  parts: Pick<TaskParts, 'options'>,
  threadID: string,
): Promise<string | null> {
  const opened = await readThreadTask(tx, threadID);

  const model = opened?.definition.model ?? null;

  if (model === null || opened?.is_ongoing === 1) {
    return model;
  }

  const models = await parts.options.listModels(tx.wired);

  if (models.some((one) => one.name === model)) {
    return model;
  }

  const task = await readTask(tx, toTaskID(threadID));

  return task?.definition.model ?? null;
}
