import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { MAIL_ADDRESS_PATTERN, MOST_ADDRESS_CHARS } from '../addresses/to-mail-address.ts';
import { THREAD_SUBJECT_TYPE } from '../constants.ts';

// A wait names your own addresses by this.
export const OWNER = '@owner';
const DOMAIN = /^@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63})+$/u;

// An address or a whole domain, in lower case.
export const senderFilter = z
  .string()
  .max(MOST_ADDRESS_CHARS)
  .refine((text) => MAIL_ADDRESS_PATTERN.test(text) || DOMAIN.test(text), {
    error: 'write one address such as sam@example.org, or a domain such as @example.org',
  })
  .toLowerCase();

const sender = z.union([z.literal(OWNER), senderFilter]);

export const mailMatch = z.strictObject({
  from: sender
    .array()
    .min(1)
    .max(20)
    .optional()
    .describe(
      'Senders, each an address such as sam@example.org, a domain such as @example.org, which leaves out its subdomains, or @owner for the addresses of {{ owner.name }}. Leave it out for any sender.',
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
    .describe('The thread that the mail joins, such as mth_8s1d, to wait for a reply.'),
});

export type MailMatch = z.output<typeof mailMatch>;
