import type { PastedSpan } from '@heynixie/agent';
import type { ReadTx } from '@heynixie/kernel';
import type { MessageRow } from '../collect-messages.ts';
import { collectMessages } from '../collect-messages.ts';
import type { ConversationScope, OpenedText } from '../types.ts';
import type { ConversationMessage } from './message-schema.ts';
import { parseMessagePayload } from './parse-message-payload.ts';

// Each field may be left out. At most one of the cursors is set, which the read operation checks.
export interface PageQuery {
  readonly afterMessageID?: string | undefined;
  readonly beforeMessageID?: string | undefined;
  readonly newest?: true | undefined;
  readonly messageID?: string | undefined;
  readonly forgotten?: true | undefined;
  readonly limit?: number | undefined;
}

export interface PageEntry {
  readonly message: ConversationMessage;
  readonly shortID: string | null;

  // the device an actor's message came from, when it had a name
  readonly sessionLabel?: string;

  // the parts of an actor's message that they pasted or dropped in
  readonly pasted?: readonly PastedSpan[];
}

interface OpenedRow {
  readonly row: MessageRow;
  readonly opened: OpenedText | null;
}

// Picks one page by seq from conversation's own table, then opens only that page's texts, oldest
// first. forgotten keeps only forgotten messages. A left-out sender's messages drop before the
// limit, so pages stay full, and a cursor may still name one.
export async function readMessagePage(
  tx: ReadTx<ConversationScope>,
  query: PageQuery,
  leftOutSenders: readonly string[] = [],
): Promise<PageEntry[]> {
  const rows = await readRows(tx, query, leftOutSenders);

  const opened: OpenedRow[] = [];

  for (const row of rows) {
    opened.push({ row, opened: row.forgotten === 1 ? null : await openText(tx, row) });
  }

  const messages = collectMessages(opened);

  return messages.flatMap((message, index) => {
    const entry = opened[index];

    return entry === undefined ? [] : [toPageEntry(message, entry)];
  });
}

const DEFAULT_LIMIT = 100;

// A backward page reads newest first and turns round.
async function readRows(
  tx: ReadTx<ConversationScope>,
  query: PageQuery,
  leftOutSenders: readonly string[],
): Promise<MessageRow[]> {
  const limit = query.limit ?? DEFAULT_LIMIT;
  let select = tx.db.selectFrom('conversation_messages').selectAll();

  if (leftOutSenders.length > 0) {
    select = select.where((eb) =>
      eb.or([eb('author_kind', '=', 'actor'), eb('author', 'not in', [...leftOutSenders])]),
    );
  }

  if (query.forgotten === true) {
    select = select.where('forgotten', '=', 1);
  }

  if (query.messageID !== undefined) {
    return select.where('message_id', '=', query.messageID).execute();
  }

  if (query.afterMessageID !== undefined) {
    const after = query.afterMessageID;

    return select
      .where('seq', '>', (sub) =>
        sub.selectFrom('conversation_messages').select('seq').where('message_id', '=', after),
      )
      .orderBy('seq')
      .limit(limit)
      .execute();
  }

  if (query.beforeMessageID !== undefined) {
    const before = query.beforeMessageID;

    const rows = await select
      .where('seq', '<', (sub) =>
        sub.selectFrom('conversation_messages').select('seq').where('message_id', '=', before),
      )
      .orderBy('seq', 'desc')
      .limit(limit)
      .execute();

    return rows.toReversed();
  }

  if (query.newest === true) {
    const rows = await select.orderBy('seq', 'desc').limit(limit).execute();

    return rows.toReversed();
  }

  return select.orderBy('seq').limit(limit).execute();
}

async function openText(tx: ReadTx<ConversationScope>, row: MessageRow): Promise<OpenedText> {
  const opened = await tx.readPayload(row.event_id);

  if (opened.kind !== 'present') {
    return opened;
  }

  return parseMessagePayload(opened.payload, row.event_id);
}

function toPageEntry(message: ConversationMessage, entry: OpenedRow): PageEntry {
  const shortID = entry.row.short_id;
  const opened = entry.opened?.kind === 'present' ? entry.opened : null;
  const sessionLabel = opened?.sessionLabel;
  const pasted = opened?.pasted;

  return {
    message,
    shortID,
    ...(sessionLabel === undefined ? {} : { sessionLabel }),
    ...(pasted === undefined ? {} : { pasted }),
  };
}
