import type { ReadTx } from '@heynixie/kernel';
import type { RecordQuery, RecordedMessage } from '@heynixie/threads';
import { readShownMessage } from '../chat/operations/read-shown-message.ts';
import type { ConversationMessage } from '../chat/schema/message-schema.ts';
import type { ChatScope } from '../chat/types.ts';
import { CONVERSATION_THREAD_ID } from '../constants.ts';
import { ORIGINAL_MEMBERSHIP_ID } from './constants.ts';
import { readHistoryMessage } from './read-history-message.ts';
import { readPublications } from './state/read-publications.ts';
import type { Caller, ThreadParts } from './types.ts';

const MOST_REPORTS = 500;

// One page of the main chat as conversation.read gives it. An agent in another thread reads none of
// it. The user's page also has the private reports posted here among its messages.
export async function readLegacyPage(
  tx: ReadTx<ChatScope>,
  parts: ThreadParts,
  caller: Caller,
  query: RecordQuery,
): Promise<ConversationMessage[]> {
  const isElsewhere =
    caller.kind === 'inbox' && caller.inbox.membershipID !== ORIGINAL_MEMBERSHIP_ID;

  if (caller.kind === 'unbound' || isElsewhere) {
    return [];
  }

  const reports =
    caller.kind === 'user' && query.isForgotten !== true
      ? await readPublications(tx, {
          threadID: CONVERSATION_THREAD_ID,
          isOldestFirst: true,
          limit: MOST_REPORTS,
        })
      : [];

  const after = reports.find((report) => report.message_id === query.after);
  const before = reports.find((report) => report.message_id === query.before);
  const { after: afterID, before: beforeID, ...rest } = query;

  const asked: RecordQuery = {
    ...rest,
    ...(after === undefined ? {} : { fromSeq: after.seq + 1 }),
    ...(before === undefined ? {} : { toSeq: before.seq - 1, isNewest: true }),
    ...(after !== undefined || afterID === undefined ? {} : { after: afterID }),
    ...(before !== undefined || beforeID === undefined ? {} : { before: beforeID }),
  };

  const page = await parts.main.readMessages(tx.wired, asked);

  const own = await Promise.all(
    page.map(async (message) => ({
      seq: message.seq,
      shown: await readShownMessage(tx.wired, message, parts.options),
    })),
  );

  if (query.messageID !== undefined) {
    return own.map((item) => item.shown);
  }

  const bounds = await readBounds(tx, parts, { query, page, after, before });

  const added = await Promise.all(
    reports
      .filter((report) => report.seq > bounds.fromSeq && report.seq < bounds.toSeq)
      .map(async (report) => {
        const [message] = await parts.chat.readRecord(tx.wired, report.inbox_id, {
          messageID: report.message_id,
          limit: 1,
        });

        return message === undefined
          ? []
          : [
              {
                seq: report.seq,
                shown: await readHistoryMessage(tx, parts, message, CONVERSATION_THREAD_ID),
              },
            ];
      }),
  );

  return [...own, ...added.flat()]
    .toSorted((first, second) => first.seq - second.seq)
    .map((item) => item.shown);
}

interface PageFacts {
  readonly query: RecordQuery;
  readonly page: readonly RecordedMessage[];
  readonly after: { readonly seq: number } | undefined;
  readonly before: { readonly seq: number } | undefined;
}

// The part of the log a page covers, so each report falls on one page.
async function readBounds(
  tx: ReadTx<ChatScope>,
  parts: ThreadParts,
  facts: PageFacts,
): Promise<{ readonly fromSeq: number; readonly toSeq: number }> {
  const query = facts.query;
  const isFull = facts.page.length === query.limit;
  const isFromEnd = query.isNewest === true || query.before !== undefined;

  const readSeq = async (messageID: string): Promise<number> => {
    const [message] = await parts.main.readMessages(tx.wired, { messageID, limit: 1 });

    return message?.seq ?? 0;
  };

  const lower = isFromEnd && isFull ? (facts.page[0]?.seq ?? 0) : 0;
  const upper = !isFromEnd && isFull ? (facts.page.at(-1)?.seq ?? 0) + 1 : Number.MAX_SAFE_INTEGER;
  let fromSeq = lower;
  let toSeq = upper;

  if (query.after !== undefined) {
    fromSeq = facts.after === undefined ? await readSeq(query.after) : facts.after.seq;
  }

  if (query.before !== undefined) {
    toSeq = facts.before === undefined ? await readSeq(query.before) : facts.before.seq;
  }

  return { fromSeq, toSeq };
}
