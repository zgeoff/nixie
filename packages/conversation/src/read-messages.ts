import type { WriteTx } from '@heynixie/core';
import { operation } from '@heynixie/core';
import { collectMessages } from './collect-messages.ts';
import { MESSAGE_COLUMNS, parseMessageRow } from './messages/parse-message-row.ts';
import type { ConversationMessage, MessageRow, OpenedText, ReadInput } from './types.ts';

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 500;

// Picks one page by seq from conversation's own table, then opens only that page's texts.
export const readMessages = operation<ReadInput, readonly ConversationMessage[]>({
  parse(input) {
    if (typeof input !== 'object' || input === null) {
      return { kind: 'invalid', issue: 'send an object, empty or with afterMessageID and limit' };
    }

    const after = 'afterMessageID' in input ? input.afterMessageID : undefined;
    const before = 'beforeMessageID' in input ? input.beforeMessageID : undefined;
    const newest = 'newest' in input ? input.newest : undefined;
    const limit = 'limit' in input ? input.limit : undefined;
    const messageID = 'messageID' in input ? input.messageID : undefined;
    const forgotten = 'forgotten' in input ? input.forgotten : undefined;

    if (after !== undefined && (typeof after !== 'string' || after === '')) {
      return {
        kind: 'invalid',
        issue: 'set afterMessageID to the last message ID of the page before',
      };
    }

    if (before !== undefined && (typeof before !== 'string' || before === '')) {
      return {
        kind: 'invalid',
        issue: 'set beforeMessageID to the first message ID of the page after',
      };
    }

    if (newest !== undefined && newest !== true) {
      return { kind: 'invalid', issue: 'set newest to true, or leave it out' };
    }

    if (messageID !== undefined && (typeof messageID !== 'string' || messageID === '')) {
      return { kind: 'invalid', issue: 'set messageID to an ID that conversation.post gave' };
    }

    if (forgotten !== undefined && forgotten !== true) {
      return { kind: 'invalid', issue: 'set forgotten to true, or leave it out' };
    }

    if ([after, before, newest, messageID].filter((cursor) => cursor !== undefined).length > 1) {
      return {
        kind: 'invalid',
        issue: 'send at most one of afterMessageID, beforeMessageID, newest and messageID',
      };
    }

    if (
      limit !== undefined &&
      (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT)
    ) {
      return { kind: 'invalid', issue: `set limit to a whole number from 1 to ${MAX_LIMIT}` };
    }

    return {
      kind: 'valid',
      input: {
        ...(after === undefined ? {} : { afterMessageID: after }),
        ...(before === undefined ? {} : { beforeMessageID: before }),
        ...(newest === undefined ? {} : { newest }),
        ...(limit === undefined ? {} : { limit }),
        ...(messageID === undefined ? {} : { messageID }),
        ...(forgotten === undefined ? {} : { forgotten }),
      },
    };
  },
  run: (tx, input) =>
    collectMessages(
      readPage(tx, input).map((row) => ({ row, opened: row.forgotten ? null : openText(tx, row) })),
    ),
});

// A backward page reads newest first and turns round, so every page is oldest first. messageID
// reads that one message, or none when no message has the ID. forgotten keeps only forgotten
// messages, so a reader can learn which ones it still shows the words of.
function readPage(tx: WriteTx, input: ReadInput): MessageRow[] {
  const limit = input.limit ?? DEFAULT_LIMIT;
  const onlyForgotten = input.forgotten === true ? 'AND forgotten = 1' : '';

  if (input.messageID !== undefined) {
    return tx
      .all(
        `SELECT ${MESSAGE_COLUMNS} FROM conversation_messages WHERE message_id = ? ${onlyForgotten}`,
        input.messageID,
      )
      .map((row) => parseMessageRow(row));
  }

  if (input.afterMessageID !== undefined) {
    return tx
      .all(
        `SELECT ${MESSAGE_COLUMNS} FROM conversation_messages
         WHERE seq > (SELECT seq FROM conversation_messages WHERE message_id = ?) ${onlyForgotten}
         ORDER BY seq LIMIT ?`,
        input.afterMessageID,
        limit,
      )
      .map((row) => parseMessageRow(row));
  }

  if (input.beforeMessageID !== undefined) {
    return tx
      .all(
        `SELECT ${MESSAGE_COLUMNS} FROM conversation_messages
         WHERE seq < (SELECT seq FROM conversation_messages WHERE message_id = ?) ${onlyForgotten}
         ORDER BY seq DESC LIMIT ?`,
        input.beforeMessageID,
        limit,
      )
      .map((row) => parseMessageRow(row))
      .toReversed();
  }

  if (input.newest === true) {
    return tx
      .all(
        `SELECT ${MESSAGE_COLUMNS} FROM conversation_messages WHERE 1 = 1 ${onlyForgotten}
         ORDER BY seq DESC LIMIT ?`,
        limit,
      )
      .map((row) => parseMessageRow(row))
      .toReversed();
  }

  return tx
    .all(
      `SELECT ${MESSAGE_COLUMNS} FROM conversation_messages WHERE 1 = 1 ${onlyForgotten}
       ORDER BY seq LIMIT ?`,
      limit,
    )
    .map((row) => parseMessageRow(row));
}

function openText(tx: WriteTx, row: MessageRow): OpenedText {
  const opened = tx.readPayload(row.event_id);

  if (opened.kind !== 'present') {
    return opened;
  }

  const text = opened.payload['text'];

  return typeof text === 'string'
    ? { kind: 'present', text }
    : { kind: 'damaged', detail: `event ${row.event_id} has no text` };
}
