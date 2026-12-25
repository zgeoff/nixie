import { z } from 'zod';
import { optionalAccountID } from '../reads/optional-account-id.ts';
import { buildSendOperation } from './build-send-operation.ts';
import type { SendDeps } from './build-send-operation.ts';
import { mailFields } from './mail-fields.ts';
import { SEND_RESULT_WORDS } from './send-result-words.ts';

const replyInput = z.strictObject({
  ...mailFields.answered,
  ...mailFields.words,
  replyWake: mailFields.replyWake,
  accountID: optionalAccountID,
});

export function buildMailReply(deps: SendDeps) {
  return buildSendOperation(deps, {
    toolName: 'gmail_reply',
    description: `Answers a mail of {{ owner.name }}'s Gmail in its thread. The answer goes where the mail asks for answers, or else to its sender, and an answer to {{ owner.name }}'s own mail goes to the people it went to. Use gmail_send for a new thread. ${SEND_RESULT_WORDS}`,
    input: replyInput,
    content: ['text', 'html', 'files'],
    toAsk: (input) => ({
      kind: 'answer',
      messageID: input.messageID,
      isReplyAll: input.replyAll ?? false,
      words: input,
    }),
    pickReplyWake: (input) => input.replyWake,
    card: { verb: 'answer', edits: ['text'] },
  });
}
