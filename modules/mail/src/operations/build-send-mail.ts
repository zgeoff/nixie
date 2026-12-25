import type { ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { mailAddress } from '../addresses/mail-address.ts';
import type { MailScope } from '../types.ts';
import { buildSendFields } from './build-send-fields.ts';
import { buildSendOperation } from './build-send-operation.ts';
import type { SendDeps } from './build-send-operation.ts';
import { SEND_RESULT_WORDS } from './constants.ts';

export function buildSendMail(deps: SendDeps) {
  return buildSendOperation(deps, {
    description: `Sends a new mail from your own address. Use it to write to someone outside a mail thread. To answer a mail, use mail_reply, which keeps the thread. ${SEND_RESULT_WORDS}`,
    input: z.strictObject({
      to: z
        .array(mailAddress)
        .min(1)
        .max(20)
        .describe('Up to 20 addresses to send to, such as ["sam@example.org"].'),
      subject: z
        .string()
        .regex(/^[^\r\n]*\S[^\r\n]*$/u, 'write a subject on one line')
        .max(998)
        .describe('The subject, up to 998 characters, such as "Saturday at 10".'),
      ...buildSendFields(deps.options.settings.replyExpiryMs),
    }),
    content: ['subject', 'text'],
    readDraft: (_tx: ReadTx<MailScope>, input) =>
      Promise.resolve({
        to: [...new Set(input.to)],
        subject: input.subject,
        references: [],
        threadID: null,
        answersID: null,
      }),
    subjectEdit: ['subject'],
  });
}
