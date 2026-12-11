import { probeSummaryKeys, removeSummaryKeys } from '@heynixie/compaction';
import {
  buildTransactionLog,
  withWriteTransaction,
  writeRecordsInTransaction,
} from '@heynixie/log/records';
import {
  modelSessionInvalidatedCodec,
  probeTranscriptKeys,
  removeTranscriptKeys,
} from '@heynixie/models';
import type { TasksContext } from '@heynixie/tasks/task';
import { readStartedTaskIDs } from '@heynixie/tasks/task';
import invariant from 'tiny-invariant';

// A definition that is withdrawn and then restored keeps its task ID, so the transaction that finds
// the task still ended writes the invalidation, and only the transcript records and summaries
// before it lose their keys. A transcript or a summary that a later step writes keeps them.
export async function removeEndedTaskKeys(
  context: Pick<TasksContext, 'log' | 'definitions'>,
  taskID: string,
): Promise<void> {
  // a kill between the 2 removals leaves summary keys with no transcript key, so either kind counts
  const isTranscriptHeld = await probeTranscriptKeys(context.log, taskID);
  const isSummaryHeld = await probeSummaryKeys(context.log, taskID);

  if (!isTranscriptHeld && !isSummaryHeld) {
    return;
  }

  const invalidatedAt = await withWriteTransaction(context.log.writer, async (tx) => {
    const ended = await readStartedTaskIDs(
      { log: buildTransactionLog(context.log, tx) },
      { end: 'ended', among: [taskID] },
    );

    if (ended.length === 0) {
      return null;
    }

    const [written] = await writeRecordsInTransaction(tx, context.log, [
      {
        kind: modelSessionInvalidatedCodec.kind,
        definitions: context.definitions(),
        thread: taskID,
        payload: modelSessionInvalidatedCodec.encode({ scope: 'task_end' }),
      },
    ]);

    invariant(written, 'the log wrote no model.session_invalidated record');

    return written.sequence;
  });

  if (invalidatedAt !== null) {
    await removeTranscriptKeys(context.log, taskID, invalidatedAt);
    await removeSummaryKeys(context.log, taskID, invalidatedAt);
  }
}
