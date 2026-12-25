import { refuse } from '@heynixie/kernel';
import { z } from 'zod';

// Every reason an operation of mail gives for doing nothing, in the words that its caller reads.
const WORDS = {
  'no-mailbox': 'No mailbox is connected. The Mailbox page is where one is connected.',
  'unknown-mail': 'No mail has this ID, or it was forgotten.',
  'only-received': 'Only mail that arrived can be listed here.',
  'no-part': 'The mail has no such part. parts says how many it has.',
  unreadable:
    "nixie couldn't read this mail: it has no plain text, and its HTML could not be read. It stays unread.",
  'no-conversation': 'A mail can only be read from a conversation or a task.',
  'no-attachment': 'The mail has no attachment with this number.',
  'not-kept':
    'nixie keeps the first 25 MiB of attachments of each mail that arrives, and this one is past that.',
  'no-file': 'One of the files is unknown, was forgotten, or is not yours to send.',
  'too-many-bytes': 'The files come to more than 25 MiB together. Send fewer or smaller ones.',
  'no-reply-address': 'The mail names no address that a reply can go to.',
} as const;

type RefusalKind = keyof typeof WORDS;

const KINDS = z.enum([
  'no-mailbox',
  'unknown-mail',
  'only-received',
  'no-part',
  'unreadable',
  'no-conversation',
  'no-attachment',
  'not-kept',
  'no-file',
  'too-many-bytes',
  'no-reply-address',
]) satisfies z.ZodType<RefusalKind>;

export const mailRefusal = z.object({ kind: KINDS });

export type MailRefusal = z.output<typeof mailRefusal>;

export function describeMailRefusal(refusal: MailRefusal): string {
  return WORDS[refusal.kind];
}

export function refuseMail(kind: RefusalKind) {
  return refuse<MailRefusal>({ kind });
}
