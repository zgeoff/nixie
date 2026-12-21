import type { ConversationMessage, MessageAuthor } from './messages/message-schema.ts';
import type { ConversationTables, OpenedText } from './types.ts';

export type MessageRow = ConversationTables['conversation_messages'];

// opened is null for a row already marked forgotten, whose text is never opened.
export function collectMessages(
  rows: readonly { readonly row: MessageRow; readonly opened: OpenedText | null }[],
): ConversationMessage[] {
  return rows.map((entry) => {
    const row = entry.row;
    const opened = entry.opened;
    const author = pickAuthor(row);
    const head = { messageID: row.message_id, atMs: row.at_ms, author };

    if (opened === null || opened.kind === 'erased') {
      return { ...head, state: 'forgotten' };
    }

    if (opened.kind === 'damaged') {
      return { ...head, state: 'damaged', detail: opened.detail };
    }

    const body = {
      messageID: row.message_id,
      atMs: row.at_ms,
      state: 'present' as const,
      text: opened.text,
      ...(opened.file === undefined ? {} : { file: opened.file }),
    };

    return author.kind === 'actor'
      ? { ...body, author, ...(opened.files === undefined ? {} : { files: [...opened.files] }) }
      : { ...body, author };
  });
}

function pickAuthor(row: MessageRow): MessageAuthor {
  return row.author_kind === 'sender'
    ? { kind: 'sender', sender: row.author }
    : { kind: 'actor', actorID: row.author };
}
