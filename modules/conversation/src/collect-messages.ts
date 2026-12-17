import type { ConversationMessage, MessageAuthor, MessageRow, OpenedText } from './types.ts';

// opened is null for a row already marked forgotten, whose text is never opened.
export function collectMessages(
  rows: readonly { readonly row: MessageRow; readonly opened: OpenedText | null }[],
): ConversationMessage[] {
  return rows.map((entry) => {
    const row = entry.row;
    const opened = entry.opened;
    const head = { messageID: row.message_id, atMs: row.at_ms, author: pickAuthor(row) };

    if (opened === null || opened.kind === 'erased') {
      return { ...head, state: 'forgotten' };
    }

    return opened.kind === 'present'
      ? {
          ...head,
          state: 'present',
          text: opened.text,
          ...(opened.file === undefined ? {} : { file: opened.file }),
        }
      : { ...head, state: 'damaged', detail: opened.detail };
  });
}

function pickAuthor(row: MessageRow): MessageAuthor {
  return row.author_kind === 'sender'
    ? { kind: 'sender', sender: row.author }
    : { kind: 'actor', actorID: row.author };
}
