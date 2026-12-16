import type { WriteTx } from '@heynixie/core';
import { operation } from '@heynixie/core';
import invariant from 'tiny-invariant';
import { MESSAGE_SUBJECT_TYPE } from './constants.ts';
import { MESSAGE_COLUMNS, parseMessageRow } from './messages/parse-message-row.ts';
import type { ForgetInput, Forgotten, MessageSource } from './types.ts';

// Erases every event about the message, so its text can no longer be read. The message keeps its
// place, author and time. A delivered message is a copy: forgetting it leaves the record it copied
// untouched, and the result names that record so the caller can forget it too.
export const forgetMessage = operation<ForgetInput, Forgotten>({
  parse(input) {
    if (
      typeof input !== 'object' ||
      input === null ||
      !('messageID' in input) ||
      typeof input.messageID !== 'string' ||
      input.messageID === ''
    ) {
      return {
        kind: 'invalid',
        issue: 'set messageID to an ID that conversation.post or conversation.read gave',
      };
    }

    return { kind: 'valid', input: { messageID: input.messageID } };
  },
  run(tx, input) {
    const found = tx.get(
      `SELECT ${MESSAGE_COLUMNS} FROM conversation_messages WHERE message_id = ?`,
      input.messageID,
    );

    if (found === undefined) {
      return { kind: 'not-found' };
    }

    const row = parseMessageRow(found);

    if (row.forgotten) {
      return { kind: 'already-forgotten' };
    }

    tx.erase({ subject: { type: MESSAGE_SUBJECT_TYPE, id: input.messageID } });

    return {
      kind: 'forgotten',
      sources: row.author_kind === 'sender' ? readSources(tx, row.message_id, row.author) : [],
    };
  },
});

function readSources(tx: WriteTx, messageID: string, sender: string): MessageSource[] {
  return tx
    .all(
      'SELECT source_type, source_id FROM conversation_sources WHERE message_id = ? ORDER BY source_type, source_id',
      messageID,
    )
    .map((source) => {
      const type = source['source_type'];
      const id = source['source_id'];

      invariant(
        typeof type === 'string' && typeof id === 'string',
        'conversation_sources columns are TEXT',
      );

      return { sender, type, id };
    });
}
