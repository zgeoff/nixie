import type { ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import type { MailScope } from '../types.ts';
import { mailIDInput } from './build-read-mail.ts';
import { buildSendFields } from './build-send-fields.ts';
import { buildSendOperation } from './build-send-operation.ts';
import type { SendDeps } from './build-send-operation.ts';
import { SEND_RESULT_WORDS } from './constants.ts';
import { readReply } from './read-reply.ts';

export function buildReplyToMail(deps: SendDeps) {
  return buildSendOperation(deps, {
    description: `Answers a mail of your own mailbox in its thread, from your own address. The answer goes to the sender of that mail, or to the first recipient of a mail that you sent. Use mail_send to start a new thread. ${SEND_RESULT_WORDS}`,
    input: z.strictObject({
      mailID: mailIDInput,
      ...buildSendFields(deps.options.settings.replyExpiryMs),
    }),
    content: ['text'],
    readDraft: async (tx: ReadTx<MailScope>, input) => {
      const reply = await readReply(tx, input.mailID);

      return typeof reply === 'string'
        ? reply
        : {
            to: [reply.to],
            subject: reply.subject,
            references: reply.references,
            threadID: reply.threadID,
            answersID: input.mailID,
          };
    },
    subjectEdit: null,
  });
}
