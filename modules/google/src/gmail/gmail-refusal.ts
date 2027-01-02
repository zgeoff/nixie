import { P, match } from 'ts-pattern';
import { z } from 'zod';
import { accountRefusal } from '../accounts/account-refusal.ts';
import { describeAccountRefusal } from '../accounts/describe-account-refusal.ts';

const WORDS = {
  'no-file': 'One of the files is unknown, was forgotten, or is not yours to send.',
  'too-many-bytes': 'The files come to more than 25 MiB together. Send fewer or smaller ones.',
  'nobody-left': 'The mail names nobody that it could go to, apart from the account itself.',
  'bad-address':
    'The mail names an address that nixie can write no mail to, so nothing can go to all of its people.',
  'draft-too-long': 'The draft is too long to show whole on a card, so nixie sends none of it.',
} as const;

type MailRefusalKind = keyof typeof WORDS;

// Why a tool that changes Gmail did nothing.
export const gmailRefusal = z.discriminatedUnion('kind', [
  ...accountRefusal.options,
  z.object({
    kind: z.enum([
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
  return match(refusal)
    .with(
      {
        kind: P.union('no-file', 'too-many-bytes', 'nobody-left', 'bad-address', 'draft-too-long'),
      },
      (mail) => WORDS[mail.kind],
    )
    .otherwise((account) => describeAccountRefusal(account, ownerName));
}
