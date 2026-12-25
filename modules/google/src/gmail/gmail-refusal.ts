import { match } from 'ts-pattern';
import { z } from 'zod';
import { accountRefusal } from '../accounts/account-refusal.ts';
import { describeAccountRefusal } from '../accounts/describe-account-refusal.ts';

const WORDS = {
  gone: 'Gmail no longer has this mail.',
  'no-part': 'The text has no such part. parts says how many it has.',
  unreadable: "nixie couldn't read this mail: it has HTML alone, and its HTML could not be read.",
  'no-conversation': 'A mail can only be read from a conversation or a task.',
  'no-attachment': 'The mail has no attachment with this ID. gmail_read lists the ones it has.',
  'too-big': 'The attachment is over 25 MiB, which is the most that nixie reads.',
  'no-file': 'One of the files is unknown, was forgotten, or is not yours to send.',
  'too-many-bytes': 'The files come to more than 25 MiB together. Send fewer or smaller ones.',
  'nobody-left': 'This mail names nobody but the account itself, so an answer would reach no one.',
  'bad-address':
    'The mail names an address that nixie can write no mail to, so nothing can go to all of its people.',
  'draft-too-long': 'The draft is too long to show whole on a card, so nixie sends none of it.',
} as const;

type MailRefusalKind = keyof typeof WORDS;

// Why a Gmail tool did nothing.
export const gmailRefusal = z.discriminatedUnion('kind', [
  ...accountRefusal.options,
  z.object({
    kind: z.enum([
      'gone',
      'no-part',
      'unreadable',
      'no-conversation',
      'no-attachment',
      'too-big',
      'no-file',
      'too-many-bytes',
      'nobody-left',
      'bad-address',
      'draft-too-long',
    ]) satisfies z.ZodType<MailRefusalKind>,
  }),
]);

export type GmailRefusal = z.output<typeof gmailRefusal>;

export function describeGmailRefusal(refusal: GmailRefusal, ownerName: string): string {
  const mail = findWords(refusal.kind);

  return (
    mail ??
    match(refusal)
      .with(
        { kind: 'no-account' },
        { kind: 'choose-account' },
        { kind: 'account-off' },
        { kind: 'sign-in-again' },
        { kind: 'not-granted' },
        { kind: 'unknown-item' },
        { kind: 'mixed-accounts' },
        (account) => describeAccountRefusal(account, ownerName),
      )
      .otherwise((other) => other.kind)
  );
}

function findWords(kind: string): string | undefined {
  return new Map<string, string>(Object.entries(WORDS)).get(kind);
}
