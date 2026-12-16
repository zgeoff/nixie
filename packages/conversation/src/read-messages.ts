import { operation } from '@heynixie/core';
import { collectMessages } from './collect-messages.ts';
import { parseMessageRow } from './messages/parse-message-row.ts';
import type { ConversationMessage, ReadInput } from './types.ts';

export const readMessages = operation<ReadInput, readonly ConversationMessage[]>({
  parse: () => ({ kind: 'valid', input: {} }),
  run: (tx) =>
    collectMessages(
      tx
        .all(
          'SELECT message_id, at_ms, author_kind, author, text FROM conversation_messages ORDER BY seq',
        )
        .map((row) => parseMessageRow(row)),
    ),
});
