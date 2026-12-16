import type { SqlRow } from '@heynixie/core';
import invariant from 'tiny-invariant';
import type { MessageRow } from '../types.ts';

// conversation_messages declares these columns STRICT, so another shape is a bug.
export function parseMessageRow(row: SqlRow): MessageRow {
  const messageID = row['message_id'];
  const atMs = row['at_ms'];
  const authorKind = row['author_kind'];
  const author = row['author'];
  const text = row['text'];

  invariant(typeof messageID === 'string', 'conversation_messages.message_id is TEXT');
  invariant(typeof atMs === 'number', 'conversation_messages.at_ms is INTEGER');
  invariant(typeof authorKind === 'string', 'conversation_messages.author_kind is TEXT');
  invariant(typeof author === 'string', 'conversation_messages.author is TEXT');

  invariant(
    typeof text === 'string' || text === null,
    'conversation_messages.text is TEXT or NULL',
  );

  return { message_id: messageID, at_ms: atMs, author_kind: authorKind, author, text };
}
