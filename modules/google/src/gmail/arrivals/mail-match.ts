import { field } from '@heynixie/kernel';
import { MOST_ADDRESS_CHARS, toMailAddress } from '@heynixie/mail-text';
import { z } from 'zod';
import { ACCOUNT_SUBJECT_TYPE } from '../../constants.ts';
import { MESSAGE_SUBJECT_TYPE, THREAD_SUBJECT_TYPE } from '../constants.ts';

const DOMAIN = /^@[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63})+$/u;

// An address in its one form, or a whole domain.
const sender = z
  .string()
  .max(MOST_ADDRESS_CHARS)
  .toLowerCase()
  .refine((text) => toMailAddress(text) === text || DOMAIN.test(text), {
    error: 'write one address such as sam@example.org, or a domain such as @example.org',
  });

export const mailMatch = z.strictObject({
  accountID: field
    .id(ACCOUNT_SUBJECT_TYPE)
    .optional()
    .describe(
      'The account that the mail comes to, such as gac_7k2d. Leave it out while only one account fits. google_list_accounts lists them.',
    ),
  from: sender
    .array()
    .min(1)
    .max(20)
    .optional()
    .describe(
      'Senders, each an address such as sam@example.org, or a domain such as @example.org, which leaves out its subdomains. Leave it out for any sender.',
    ),
  subject: z
    .string()
    .min(1)
    .max(200)
    .optional()
    .describe('Words that the subject holds, in any case, such as invoice.'),
  threadID: field
    .id(THREAD_SUBJECT_TYPE)
    .optional()
    .describe('The thread that the mail joins, such as gth_8s1d.'),
  answersID: field
    .id(MESSAGE_SUBJECT_TYPE)
    .optional()
    .describe('A message that gmail_send or gmail_reply sent, to wait for an answer to it.'),
});

export type MailMatch = z.output<typeof mailMatch>;
