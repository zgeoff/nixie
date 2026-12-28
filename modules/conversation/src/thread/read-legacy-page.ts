import type { ReadTx } from '@heynixie/kernel';
import type { RecordQuery, RecordedMessage } from '@heynixie/threads';
import { match } from 'ts-pattern';
import { readShownMessage } from '../chat/operations/read-shown-message.ts';
import type { ConversationMessage } from '../chat/schema/message-schema.ts';
import type { ChatScope } from '../chat/types.ts';
import { CONVERSATION_THREAD_ID } from '../constants.ts';
import { ORIGINAL_MEMBERSHIP_ID } from './constants.ts';
import { pickPageItems } from './pick-page-items.ts';
import { readHistoryMessage } from './read-history-message.ts';
import { readPublications } from './state/read-publications.ts';
import type { Caller, PublicationRow, ThreadParts } from './types.ts';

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

  // The reports are the user's alone.
  const items =
    caller.kind === 'user'
      ? await readWithReports(tx, parts, query)
      : await readOwnItems(tx, parts, query);

  return Promise.all(items.map((item) => readShown(tx, parts, item)));
}

// A message of the record, or a report published here, at its place in the log.
type Item =
  | { readonly kind: 'own'; readonly seq: number; readonly message: RecordedMessage }
  | { readonly kind: 'report'; readonly seq: number; readonly message: RecordedMessage };

async function readWithReports(
  tx: ReadTx<ChatScope>,
  parts: ThreadParts,
  query: RecordQuery,
): Promise<readonly Item[]> {
  if (query.messageID !== undefined) {
    const own = await readOwnItems(tx, parts, query);

    return own.length > 0
      ? own
      : readReportItems(tx, parts, {
          messageID: query.messageID,
          ...(query.isForgotten === undefined ? {} : { isForgotten: query.isForgotten }),
        });
  }

  const cursorID = query.after ?? query.before;
  const report = cursorID === undefined ? undefined : await readReport(tx, cursorID);

  const cursorSeq =
    cursorID === undefined ? null : await readCursorSeq(tx, parts, { cursorID, report });

  // A page from a message that the chat doesn't have is empty.
  if (cursorSeq === undefined) {
    return [];
  }

  const isFromEnd = query.before !== undefined || query.isNewest === true;
  const asked = report === undefined ? query : toPlacedQuery(query, report.seq);

  const own = await readOwnItems(tx, parts, asked);

  const reports = await readReportItems(tx, parts, {
    ...(query.before === undefined || cursorSeq === null ? {} : { beforeSeq: cursorSeq }),
    ...(query.after === undefined || cursorSeq === null ? {} : { afterSeq: cursorSeq }),
    ...(query.isForgotten === undefined ? {} : { isForgotten: query.isForgotten }),
    isOldestFirst: !isFromEnd,
    limit: query.limit,
  });

  return pickPageItems(own, reports, { limit: query.limit, isFromEnd });
}

async function readOwnItems(
  tx: ReadTx<ChatScope>,
  parts: ThreadParts,
  query: RecordQuery,
): Promise<readonly Item[]> {
  const messages = await parts.main.readMessages(tx.wired, query);

  return messages.map((message) => ({ kind: 'own', seq: message.seq, message }));
}

interface ReportQuery {
  readonly messageID?: string;
  readonly beforeSeq?: number;
  readonly afterSeq?: number;
  readonly isForgotten?: true;
  readonly isOldestFirst?: boolean;
  readonly limit?: number;
}

async function readReportItems(
  tx: ReadTx<ChatScope>,
  parts: ThreadParts,
  query: ReportQuery,
): Promise<readonly Item[]> {
  const { isForgotten, limit = 1, ...place } = query;

  const reports = await readPublications(tx, {
    threadID: CONVERSATION_THREAD_ID,
    ...place,

    // Only a report's record says whether it is forgotten, so a page of those looks at every one.
    limit: isForgotten === true ? Number.MAX_SAFE_INTEGER : limit,
  });

  const items = await Promise.all(
    reports.map(async (report): Promise<readonly Item[]> => {
      const [message] = await parts.chat.readRecord(tx.wired, report.inbox_id, {
        messageID: report.message_id,
        ...(isForgotten === undefined ? {} : { isForgotten }),
        limit: 1,
      });

      return message === undefined ? [] : [{ kind: 'report', seq: report.seq, message }];
    }),
  );

  return items.flat();
}

async function readReport(
  tx: ReadTx<ChatScope>,
  messageID: string,
): Promise<PublicationRow | undefined> {
  const [report] = await readPublications(tx, {
    threadID: CONVERSATION_THREAD_ID,
    messageID,
    limit: 1,
  });

  return report;
}

interface Cursor {
  readonly cursorID: string;
  readonly report: PublicationRow | undefined;
}

// Where the message a page starts from sits in the log, or undefined when the chat has none.
async function readCursorSeq(
  tx: ReadTx<ChatScope>,
  parts: ThreadParts,
  cursor: Cursor,
): Promise<number | undefined> {
  if (cursor.report !== undefined) {
    return cursor.report.seq;
  }

  const query = { messageID: cursor.cursorID, limit: 1 };

  const [message] = await parts.main.readMessages(tx.wired, query);

  return message?.seq;
}

// The record has no message of a report, so a page beside one is asked for by its place.
function toPlacedQuery(query: RecordQuery, seq: number): RecordQuery {
  const { after, before, ...rest } = query;

  return after === undefined
    ? { ...rest, isNewest: true, toSeq: seq - 1 }
    : { ...rest, fromSeq: seq + 1 };
}

function readShown(
  tx: ReadTx<ChatScope>,
  parts: ThreadParts,
  item: Item,
): Promise<ConversationMessage> {
  return match(item)
    .with({ kind: 'own' }, (own) => readShownMessage(tx.wired, own.message, parts.options))
    .with({ kind: 'report' }, (report) =>
      readHistoryMessage(tx, parts, report.message, CONVERSATION_THREAD_ID),
    )
    .exhaustive();
}
