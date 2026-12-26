import { runRead } from '../../system/act/run-read.ts';
import type { ActionRecord } from '../../system/activity/types.ts';
import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';
import type { NixieClient } from '../../system/types.ts';
import { MESSAGE_OPERATION } from './constants.ts';

const pageSize = 200;

// The newest record of each message to a task that the conversation asked for from this time on.
export async function readSentActions(
  nixie: NixieClient,
  fromMs: number,
): Promise<readonly ActionRecord[]> {
  const records = new Map<string, ActionRecord>();

  let afterSeq: number | undefined;
  let hasMore = true;

  while (hasMore) {
    const page = await runRead(nixie, 'kernel.activity', {
      about: { type: 'threads.thread', id: CONVERSATION_THREAD_ID },
      fromMs,
      limit: pageSize,
      ...(afterSeq === undefined ? {} : { afterSeq }),
    });

    // Pages come oldest first, and an action shows again once its result changes.
    for (const record of page.records.filter((one) => one.operation === MESSAGE_OPERATION)) {
      records.set(record.id, record);
    }

    afterSeq = page.nextAfterSeq;
    hasMore = page.hasMore;
  }

  return [...records.values()];
}
