import { runRead } from '../../system/act/run-read.ts';
import type { ActionRecord } from '../../system/activity/types.ts';
import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';
import type { NixieClient } from '../../system/types.ts';
import { MESSAGE_OPERATION, THREAD_SUBJECT_TYPE } from './constants.ts';

const pageSize = 200;

// Each message to a task that the conversation asked for from this time on.
export async function readSentActions(
  nixie: NixieClient,
  fromMs: number,
  signal: AbortSignal,
): Promise<readonly ActionRecord[]> {
  const records: ActionRecord[] = [];
  let afterSeq: number | undefined;
  let hasMore = true;

  while (hasMore) {
    const page = await runRead(nixie, 'kernel.activity', {
      about: { type: THREAD_SUBJECT_TYPE, id: CONVERSATION_THREAD_ID },
      fromMs,
      limit: pageSize,
      ...(afterSeq === undefined ? {} : { afterSeq }),
    });

    // A page read after the caller left would only start the next one.
    signal.throwIfAborted();
    records.push(...page.records.filter((record) => record.operation === MESSAGE_OPERATION));

    afterSeq = page.nextAfterSeq;
    hasMore = page.hasMore;
  }

  return records;
}
