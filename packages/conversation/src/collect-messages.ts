import type { ConversationMessage, MessageAuthor, MessageRow } from './types.ts';

export function collectMessages(rows: readonly MessageRow[]): ConversationMessage[] {
  return rows.map((row) => {
    const head = { messageID: row.message_id, atMs: row.at_ms, author: pickAuthor(row) };

    return row.text === null
      ? { ...head, state: 'forgotten' }
      : { ...head, state: 'present', text: row.text };
  });
}

function pickAuthor(row: MessageRow): MessageAuthor {
  return row.author_kind === 'sender'
    ? { kind: 'sender', sender: row.author }
    : { kind: 'actor', actorID: row.author };
}
