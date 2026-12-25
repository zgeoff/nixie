import { field } from '@heynixie/kernel';
import { MOST_ADDRESS_CHARS } from '@heynixie/mail-text';
import { z } from 'zod';
import { toReachedAddress } from '../../addresses/to-reached-address.ts';
import { ACCOUNT_SUBJECT_TYPE } from '../../constants.ts';
import { MESSAGE_SUBJECT_TYPE, THREAD_SUBJECT_TYPE } from '../constants.ts';

// An address in its one form, or a whole domain in the form that an address has it.
const sender = z
  .string()
  .max(MOST_ADDRESS_CHARS)
  .overwrite((text) => toSender(text) ?? text)
  .refine((text) => toSender(text) === text, {
    error: 'write one address such as sam@example.org, or a domain such as @example.org',
  });

export const mailMatch = z.strictObject({
  accountID: field
    .id(ACCOUNT_SUBJECT_TYPE)
    .describe(
      'The account that the mail comes to, such as gac_7k2d. google_list_accounts lists them.',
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
    .describe('A message that you sent from Gmail, such as gms_4k2p, to wait for an answer to it.'),
});

export type MailMatch = z.output<typeof mailMatch>;

function toSender(text: string): string | null {
  const trimmed = text.trim();

  if (!trimmed.startsWith('@')) {
    return toReachedAddress(trimmed);
  }

  const address = toReachedAddress(`any${trimmed}`);

  return address === null ? null : address.slice(address.lastIndexOf('@'));
}
