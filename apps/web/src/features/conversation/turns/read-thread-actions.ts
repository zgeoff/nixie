import { runRead } from '../../../system/act/run-read.ts';
import type { ActionRecord } from '../../../system/activity/types.ts';
import { CONVERSATION_THREAD_ID } from '../../../system/timeline/constants.ts';
import type { InboxID, NixieClient } from '../../../system/types.ts';
import type { ActionRange } from './pick-action-range.ts';

const pageSize = 200;

// The newest record of each action that nixie took for the conversation in the range, or that is open.
export async function readThreadActions(
  nixie: NixieClient,
  picked: ActionRange | { readonly state: 'open' },
  threadID: InboxID = CONVERSATION_THREAD_ID,
): Promise<readonly ActionRecord[]> {
  const records = new Map<string, ActionRecord>();

  let afterSeq: number | undefined;
  let hasMore = true;

  while (hasMore) {
    const page = await runRead(nixie, 'kernel.activity', {
      about: { type: 'threads.thread', id: threadID },
      ...picked,
      limit: pageSize,
      ...(afterSeq === undefined ? {} : { afterSeq }),
    });

    // Pages come oldest first, and an action shows again once its result changes.
    for (const record of page.records) {
      records.set(record.id, record);
    }

    afterSeq = page.nextAfterSeq;
    hasMore = page.hasMore;
  }

  return [...records.values()];
}
