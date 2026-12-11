import { removeSummaryKeys } from '@heynixie/compaction';
import type { TasksContext } from '@heynixie/tasks/task';
import type { SessionCleanupCause } from '../types';
import { readForgottenRecordThread } from './read-forgotten-record-thread';

// A summary on the forgotten record's thread can copy its text. The forget removes those summaries'
// keys whatever the state of the thread's task, so a task that ends while the forget runs keeps
// none. A thread the cause does not name keeps its summaries.
export async function removeForgottenThreadSummaries(
  context: TasksContext,
  cause: SessionCleanupCause,
): Promise<void> {
  const thread = await readForgottenRecordThread(context, cause);

  if (thread !== null) {
    await removeSummaryKeys(context.log, thread, null);
  }
}
