import { removeSummaryKeys } from '@heynixie/compaction';
import type { TasksContext } from '@heynixie/tasks/task';
import { readStartedTaskIDs } from '@heynixie/tasks/task';
import type { SessionCleanupCause } from '../types';
import { readForgottenRecordThread } from './read-forgotten-record-thread';

// A forget cleans the sessions of open tasks only, and a summary on the thread of a task that has
// ended can still copy the forgotten record's text, so the forget removes those summaries' keys.
// A thread the cause does not name keeps its summaries.
export async function removeEndedThreadSummaries(
  context: TasksContext,
  cause: SessionCleanupCause,
): Promise<void> {
  const thread = await readForgottenRecordThread(context, cause);

  if (thread === null) {
    return;
  }

  const ended = await readStartedTaskIDs(context, { end: 'ended', among: [thread] });

  if (ended.length === 0) {
    return;
  }

  await removeSummaryKeys(context.log, thread, null);
}
