import { z } from 'zod';
import { optionalAccountID } from '../reads/optional-account-id.ts';
import { buildSendOperation } from './build-send-operation.ts';
import type { SendDeps } from './build-send-operation.ts';
import { MOST_PEOPLE, mailFields } from './mail-fields.ts';
import { SEND_RESULT_WORDS } from './send-result-words.ts';

const sendInput = z
  .strictObject({
    ...mailFields.people,
    subject: mailFields.subject,
    ...mailFields.words,
    replyWake: mailFields.replyWake,
    accountID: optionalAccountID,
  })
  .refine((input) => [input.to, input.cc ?? [], input.bcc ?? []].flat().length <= MOST_PEOPLE, {
    error: 'name up to 20 addresses in to, cc and bcc together',
  });

export function buildMailSend(deps: SendDeps) {
  return buildSendOperation(deps, {
    toolName: 'gmail_send',
    description: `Sends a new mail from {{ owner.name }}'s Gmail, in a thread of its own. Use it when {{ owner.name }} asks you to write to someone in their name. Use gmail_reply to answer a mail. ${SEND_RESULT_WORDS}`,
    input: sendInput,
    content: ['subject', 'text', 'html', 'files'],
    toAsk: (input) => ({
      kind: 'new',
      accountID: input.accountID,
      to: input.to,
      cc: input.cc ?? [],
      bcc: input.bcc ?? [],
      subject: input.subject,
      words: input,
    }),
    pickReplyWake: (input) => input.replyWake,
    card: { verb: 'send', edits: ['subject', 'text'] },
  });
}
