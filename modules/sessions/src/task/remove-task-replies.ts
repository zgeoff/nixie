import { readRecords } from '@heynixie/log/records';
import type { TasksContext } from '@heynixie/tasks/task';
import type { InStepActions } from '../types';

// The runner's tasks share one map of replies, keyed by the sequence of each call's outcome, and
// that outcome sits on its task's thread. A cleanup drops the replies of the task it cleans and
// keeps every other task's, which that task's next turn still reads with their images.
export async function removeTaskReplies(
  context: Pick<TasksContext, 'log'>,
  replies: InStepActions['replies'],
  taskID: string,
): Promise<void> {
  const sequences = [...replies.keys()];

  if (sequences.length === 0) {
    return;
  }

  const outcomes = await readRecords(context.log, {
    afterSequence: 0,
    thread: taskID,
    sequences,
    limit: sequences.length,
  });

  for (const entry of outcomes) {
    replies.delete(entry.record.sequence);
  }
}
