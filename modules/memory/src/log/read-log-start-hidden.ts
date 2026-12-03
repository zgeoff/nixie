import { readOpenErasures } from '@heynixie/log/erasure';
import type { Log } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';
import { modelReplyVoidedCodec } from '@heynixie/models';
import { conversationTaskID } from '@heynixie/tasks/task';
import { readLastSequence } from './read-last-sequence';

// What the log already keeps out of the index when the index starts.
export interface LogStartHidden {
  // the records that an unfinished forget targets
  readonly records: readonly number[];

  // for each thread that an unfinished reset targets, the last sequence it held
  readonly threads: ReadonlyMap<string, number>;

  // the replies that a void in the log took back
  readonly voidedReplies: readonly number[];
}

// The build adds a message only when none of these hides it, so a message whose key is still live
// because its forget did not finish, or a reply that a later void took back, never shows.
export async function readLogStartHidden(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
): Promise<LogStartHidden> {
  const open = await readOpenErasures(log);
  const last = await readLastSequence(log);

  const records = open.flatMap((erasure) =>
    erasure.started.kind === 'record' ? [Number(erasure.started.targetID)] : [],
  );

  const hasConversationReset = open.some((erasure) => erasure.started.kind === 'conversation');
  const resets: [string, number][] = hasConversationReset ? [[conversationTaskID, last]] : [];

  return {
    records,
    threads: new Map(resets),
    voidedReplies: await readVoidedReplies(log),
  };
}

const voidBatchSize = 100;

async function readVoidedReplies(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
): Promise<readonly number[]> {
  const replies: number[] = [];
  let after = 0;
  let isLast = false;

  while (!isLast) {
    const batch = await readRecords(log, {
      afterSequence: after,
      kinds: [modelReplyVoidedCodec.kind],
      limit: voidBatchSize,
    });

    for (const read of batch) {
      replies.push(modelReplyVoidedCodec.decode(read.record.payload).replySequence);
    }

    after = batch.at(-1)?.record.sequence ?? after;
    isLast = batch.length < voidBatchSize;
  }

  return replies;
}
