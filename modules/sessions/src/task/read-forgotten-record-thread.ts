import { readRecords } from '@heynixie/log/records';
import type { TasksContext } from '@heynixie/tasks/task';
import type { SessionCleanupCause } from '../types';

// The thread of the record a forget or a reset names, or null for any other cause. The forget
// deletes the record's key and keeps its row, so a rerun at start reads the same thread.
export async function readForgottenRecordThread(
  context: TasksContext,
  cause: SessionCleanupCause,
): Promise<string | null> {
  const sequence = pickCauseSequence(cause);

  if (sequence === null) {
    return null;
  }

  const [entry] = await readRecords(context.log, {
    afterSequence: sequence - 1,
    sequences: [sequence],
    limit: 1,
  });

  return entry?.record.thread ?? null;
}

function pickCauseSequence(cause: SessionCleanupCause): number | null {
  if ('recordSequence' in cause) {
    return cause.recordSequence;
  }

  return 'resetSequence' in cause ? cause.resetSequence : null;
}
