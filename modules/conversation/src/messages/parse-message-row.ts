import type { SqlRow } from '@heynixie/core';
import invariant from 'tiny-invariant';
import type { MessageRow } from '../types.ts';

export const MESSAGE_COLUMNS =
  'message_id, event_id, seq, at_ms, author_kind, author, forgotten, context_id';

// conversation_messages declares these columns STRICT, so another shape is a bug.
export function parseMessageRow(row: SqlRow): MessageRow {
  const messageID = row['message_id'];
  const eventID = row['event_id'];
  const seq = row['seq'];
  const atMs = row['at_ms'];
  const authorKind = row['author_kind'];
  const author = row['author'];
  const forgotten = row['forgotten'];
  const contextID = row['context_id'];

  invariant(typeof messageID === 'string', 'conversation_messages.message_id is TEXT');
  invariant(typeof eventID === 'string', 'conversation_messages.event_id is TEXT');
  invariant(typeof seq === 'number', 'conversation_messages.seq is INTEGER');
  invariant(typeof atMs === 'number', 'conversation_messages.at_ms is INTEGER');
  invariant(typeof authorKind === 'string', 'conversation_messages.author_kind is TEXT');
  invariant(typeof author === 'string', 'conversation_messages.author is TEXT');
  invariant(forgotten === 0 || forgotten === 1, 'conversation_messages.forgotten is 0 or 1');

  invariant(
    contextID === null || typeof contextID === 'string',
    'conversation_messages.context_id is TEXT or null',
  );

  return {
    message_id: messageID,
    event_id: eventID,
    seq,
    at_ms: atMs,
    author_kind: authorKind,
    author,
    forgotten: forgotten === 1,
    context_id: contextID,
  };
}
