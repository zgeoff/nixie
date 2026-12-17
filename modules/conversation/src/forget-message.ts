import type { WriteTx } from '@heynixie/core';
import { operation } from '@heynixie/core';
import invariant from 'tiny-invariant';
import { CONTEXT_SUBJECT_TYPE, MESSAGE_SUBJECT_TYPE } from './constants.ts';
import { MESSAGE_COLUMNS, parseMessageRow } from './messages/parse-message-row.ts';
import type { ForgetInput, Forgotten, MessageSource } from './types.ts';

// Erases every event about the message; it keeps its place, author and time. A delivered copy leaves
// its source and names it. An imported message also erases what it was copied from and its
// thread's imported session material, which the earlier system dropped on any forget in the thread.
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

    const copies = readImportedCopies(tx, row.message_id, row.context_id);

    tx.erase({ subject: { type: MESSAGE_SUBJECT_TYPE, id: input.messageID } });

    if (row.context_id !== null) {
      tx.erase({ subject: { type: CONTEXT_SUBJECT_TYPE, id: row.context_id } });
    }

    for (const eventID of copies) {
      tx.erase({ eventID });
    }

    return {
      kind: 'forgotten',
      sources: row.author_kind === 'sender' ? readSources(tx, row.message_id, row.author) : [],
    };
  },
});

function readImportedCopies(tx: WriteTx, messageID: string, contextID: string | null): string[] {
  return tx
    .all(
      `SELECT copied_from FROM conversation_copies
       WHERE (holder_type = 'message' AND holder_id = ?) OR (holder_type = 'context' AND holder_id = ?)
       ORDER BY copied_from`,
      messageID,
      contextID,
    )
    .map((copy) => {
      const eventID = copy['copied_from'];

      invariant(typeof eventID === 'string', 'conversation_copies.copied_from is TEXT');

      return eventID;
    });
}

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
