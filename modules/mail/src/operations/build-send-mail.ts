import { field } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { mailAddress } from '../addresses/mail-address.ts';
import type { MailScope } from '../types.ts';
import { mailIDInput } from './build-read-mail.ts';
import { buildSendOperation } from './build-send-operation.ts';
import type { SendDeps } from './build-send-operation.ts';
import { parseReplyWake } from './parse-reply-wake.ts';
import { readReply } from './read-reply.ts';

const MOST_TEXT_CHARS = 100_000;

const shared = {
  text: z
    .string()
    .regex(/\S/u, 'write the words to send')
    .max(MOST_TEXT_CHARS)
    .describe('The plain text of the mail, up to 100,000 characters.'),
  files: z
    .array(field.file())
    .max(10)
    .exactOptional()
    .describe('The IDs of up to 10 files to attach, up to 25 MiB together.'),
  replyWake: z
    .string()
    .refine((text) => text === 'off' || parseReplyWake(text) !== null, {
      error: 'write a length from 1m to 3650d, such as 12h, or off',
    })
    .exactOptional()
    .describe(
      'How long an answer to this mail wakes you, from 1m to 3650d, such as 12h, or off for not at all. Leave it out for 7 days.',
    ),
};

const sendInput = z.strictObject({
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
  ...shared,
});

const replyInput = z.strictObject({ mailID: mailIDInput, ...shared });

const RESULT_WORDS =
  'The result holds the mail, its thread, and the trigger that wakes you when someone answers, which triggers_stop ends. When {{ owner.name }} has to approve the mail first, the result comes later.';

export function buildSendMail(deps: SendDeps) {
  return buildSendOperation(deps, {
    description: `Sends a new mail from your own address. Use it to write to someone outside a mail thread. To answer a mail, use mail_reply, which keeps the thread. ${RESULT_WORDS}`,
    input: sendInput,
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

export function buildReplyToMail(deps: SendDeps) {
  return buildSendOperation(deps, {
    description: `Answers a mail of your own mailbox in its thread, from your own address. The answer goes to the sender of that mail, or to the first recipient of a mail that you sent. Use mail_send to start a new thread. ${RESULT_WORDS}`,
    input: replyInput,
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
