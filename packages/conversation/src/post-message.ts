import { operation } from '@heynixie/core';
import { MESSAGE_SUBJECT_TYPE, POSTED_KIND } from './constants.ts';
import type { PostInput, Posted } from './types.ts';

export const postMessage = operation<PostInput, Posted>({
  parse(input) {
    if (
      typeof input !== 'object' ||
      input === null ||
      !('text' in input) ||
      typeof input.text !== 'string' ||
      input.text.trim() === ''
    ) {
      return { kind: 'invalid', issue: 'set text to the words of the message' };
    }

    return { kind: 'valid', input: { text: input.text } };
  },
  run(tx, input) {
    const messageID = tx.newID();

    tx.append({
      kind: POSTED_KIND,
      subject: { type: MESSAGE_SUBJECT_TYPE, id: messageID },
      payload: { text: input.text },
    });

    return { messageID };
  },
});
