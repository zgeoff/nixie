import { runRead } from '../../system/act/run-read.ts';
import type { ActionRecord } from '../../system/activity/types.ts';
import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';
import type { NixieClient } from '../../system/types.ts';
import { MESSAGE_OPERATION, THREAD_SUBJECT_TYPE } from './constants.ts';

interface SentRequest {
  readonly threadID: string;
  readonly fromMs: number;
  readonly placeAtMs?: number | undefined;
}

// The messages a thread sent from this time on.
export async function readSentActions(
  nixie: NixieClient,
  request: SentRequest,
  signal: AbortSignal,
): Promise<readonly ActionRecord[]> {
  const threadID = request.threadID;
  const fromMs = request.fromMs;
  const placeAtMs = request.placeAtMs;
  const operation = threadID === CONVERSATION_THREAD_ID ? MESSAGE_OPERATION : 'tasks.send';
  const about = { type: THREAD_SUBJECT_TYPE, id: threadID };

  const records = await readMessages(nixie, operation, { about, fromMs }, signal);

  // Activity filters by request time. A card can delay delivery until a later page.
  if (placeAtMs !== undefined && !records.some((record) => isDeliveryAt(record, placeAtMs))) {
    const earlier = await readMessages(nixie, operation, { about, toMs: fromMs }, signal);

    records.push(...earlier.filter((record) => isDeliveryAt(record, placeAtMs)));
  }

  return records;
}

interface MessageFilter {
  readonly about: { readonly type: string; readonly id: string };
  readonly fromMs?: number;
  readonly toMs?: number;
}

const pageSize = 200;

async function readMessages(
  nixie: NixieClient,
  operation: string,
  filter: MessageFilter,
  signal: AbortSignal,
) {
  const records: ActionRecord[] = [];
  let afterSeq: number | undefined;
  let hasMore = true;

  while (hasMore) {
    const page = await runRead(nixie, 'kernel.activity', {
      ...filter,
      limit: pageSize,
      ...(afterSeq === undefined ? {} : { afterSeq }),
    });

    // A page read after the caller left would only start the next one.
    signal.throwIfAborted();
    records.push(...page.records.filter((record) => record.operation === operation));

    afterSeq = page.nextAfterSeq;
    hasMore = page.hasMore;
  }

  return records;
}

function isDeliveryAt(record: ActionRecord, atMs: number): boolean {
  return record.result === 'done' && (record.rulings.at(-1)?.atMs ?? record.atMs) === atMs;
}
