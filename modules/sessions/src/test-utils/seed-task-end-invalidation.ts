import type { LogRecord } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';
import { modelSessionInvalidatedCodec } from '@heynixie/models';
import type { TasksContext } from '@heynixie/tasks/task';
import invariant from 'tiny-invariant';
import { removeEndedTaskKeys } from '../task/remove-ended-task-keys';

// The invalidation that the removal of an ended task's keys writes. The task must have ended and
// still hold the keys of a transcript or a summary.
export async function seedTaskEndInvalidation(
  context: Pick<TasksContext, 'log' | 'definitions'>,
  taskID: string,
): Promise<LogRecord> {
  await removeEndedTaskKeys(context, taskID);

  const [entry] = await readRecords(context.log, {
    afterSequence: 0,
    thread: taskID,
    kinds: [modelSessionInvalidatedCodec.kind],
  });

  invariant(entry, 'the task held no keys, or had not ended');

  return entry.record;
}
