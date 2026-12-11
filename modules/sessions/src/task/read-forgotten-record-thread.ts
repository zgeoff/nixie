import { readRecords } from '@heynixie/log/records';
import type { TasksContext } from '@heynixie/tasks/task';
import type { SessionCleanupCause } from '../types';

// The thread of the record a forget names, or null for any other cause. The forget deletes the
// record's key and keeps its row, so a rerun at start reads the same thread.
export async function readForgottenRecordThread(
  context: TasksContext,
  cause: SessionCleanupCause,
): Promise<string | null> {
  if (!('recordSequence' in cause)) {
    return null;
  }

  const [entry] = await readRecords(context.log, {
    afterSequence: cause.recordSequence - 1,
    sequences: [cause.recordSequence],
    limit: 1,
  });

  return entry?.record.thread ?? null;
}
