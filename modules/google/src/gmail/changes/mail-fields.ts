import { field } from '@heynixie/kernel';
import { MOST_ADDRESS_CHARS } from '@heynixie/mail-text';
import { z } from 'zod';
import { toReachedAddress } from '../../addresses/to-reached-address.ts';
import { MESSAGE_SUBJECT_TYPE } from '../constants.ts';
import { parseReplyWake } from '../words/parse-reply-wake.ts';

const MOST_TEXT_CHARS = 100_000;
const MOST_HTML_CHARS = 500_000;

// An address in its one form, so the rules, the card and the mail hold the same.
const mailAddress = z
  .string()
  .max(MOST_ADDRESS_CHARS)
  .overwrite((text) => toReachedAddress(text) ?? text)
  .refine((text) => toReachedAddress(text) === text, {
    error:
      'write one address such as sam@example.org, with no name and with plain letters before the @',
  });

export const MOST_PEOPLE = 20;
const people = z.array(mailAddress).max(MOST_PEOPLE);

const peopleFields = {
  to: people
    .min(1)
    .describe(
      'The addresses to send to, such as ["sam@example.org"]. to, cc and bcc hold up to 20 in all.',
    ),
  cc: people.exactOptional().describe('The addresses that get a copy.'),
  bcc: people.exactOptional().describe('The addresses that get a copy which nobody else sees.'),
};

const subject = z
  .string()
  .regex(/^[^\r\n]*\S[^\r\n]*$/u, 'write a subject on one line')
  .max(989)
  .describe('The subject, up to 989 characters, such as "Saturday at 10".');

const words = {
  text: z
    .string()
    .regex(/\S/u, 'write the words to send')
    .max(MOST_TEXT_CHARS)
    .describe('The plain text of the mail, up to 100,000 characters.'),
  html: z
    .string()
    .min(1)
    .max(MOST_HTML_CHARS)
    .exactOptional()
    .describe('The same words as HTML, for a mail with a layout. Leave it out for plain text.'),
  files: z
    .array(field.file())
    .max(10)
    .exactOptional()
    .describe('The IDs of up to 10 files to attach, up to 25 MiB together.'),
};

const answered = {
  messageID: field
    .id(MESSAGE_SUBJECT_TYPE)
    .describe('The ID of the message to answer, such as gms_4k2p.'),
  replyAll: z
    .boolean()
    .exactOptional()
    .describe('true to answer everyone on the mail. Leave it out to answer its sender alone.'),
};

const replyWake = z
  .string()
  .refine((text) => text === 'off' || parseReplyWake(text) !== null, {
    error: 'write a length from 1m to 3650d, such as 12h, or off',
  })
  .exactOptional()
  .describe(
    'How long an answer to this mail wakes you, from 1m to 3650d, such as 12h, or off for not at all. Leave it out for the usual length.',
  );

// The fields that the tools which write a mail share.
export const mailFields = { people: peopleFields, subject, words, answered, replyWake };
