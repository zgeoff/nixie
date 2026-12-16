import { operation } from '@heynixie/core';
import { MESSAGE_SUBJECT_TYPE } from './constants.ts';
import { parseMessageRow } from './messages/parse-message-row.ts';
import type { ForgetInput, Forgotten } from './types.ts';

// Erases every event about the message, so its text can no longer be read from the log or from
// the conversation's own tables. The message keeps its place, author and time.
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
      'SELECT message_id, at_ms, author_kind, author, text FROM conversation_messages WHERE message_id = ?',
      input.messageID,
    );

    if (found === undefined) {
      return { kind: 'not-found' };
    }

    if (parseMessageRow(found).text === null) {
      return { kind: 'already-forgotten' };
    }

    tx.erase({ subject: { type: MESSAGE_SUBJECT_TYPE, id: input.messageID } });

    return { kind: 'forgotten' };
  },
});
