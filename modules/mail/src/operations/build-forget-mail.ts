import { done, refuse } from '@heynixie/kernel';
import type { DescriptionField, Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { MAIL_SUBJECT_TYPE } from '../constants.ts';
import { readMail, readMailRow } from '../state/read-mails.ts';
import type { MailScope } from '../types.ts';
import { mailIDInput } from './build-read-mail.ts';
import { readHasMail } from './read-has-mail.ts';
import { describeMailRefusal, mailRefusal } from './refuse-mail.ts';
import type { MailRefusal } from './refuse-mail.ts';

const forgetInput = z.strictObject({ mailID: mailIDInput });

const forgetOutput = z.object({
  kind: z.literal('forgotten'),

  // A damaged record hid what it links to, so something that quotes the mail may stay.
  mayLeaveQuotes: z.literal(true).exactOptional(),
});

// Erases the words of the mail, its files, each message that named it and each result that opened it.
export function buildForgetMail(): Operation<
  MailScope,
  z.output<typeof forgetInput>,
  z.output<typeof forgetOutput>,
  MailRefusal
> {
  return {
    description:
      "Erases one mail of the assistant's mailbox for good: its people, its words and its files, with each message that told of it. The mail service keeps its own copy.",
    input: forgetInput,
    output: forgetOutput,
    refusal: mailRefusal,
    describeRefusal: describeMailRefusal,
    isOffered: readHasMail,
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: async (input, tx) => ({
      sentence: 'Forget a mail',
      fields: await readFields(tx, input.mailID),
    }),
    apply: async (tx, input) => {
      const row = await readMailRow(tx, input.mailID);

      if (row === undefined || row.event_id === null) {
        return refuse({ kind: 'unknown-mail' as const });
      }

      const erased = await tx.forget({ type: MAIL_SUBJECT_TYPE, id: row.mail_id });

      return done({
        kind: 'forgotten' as const,
        ...(erased.mayLeaveQuotes === true ? { mayLeaveQuotes: true as const } : {}),
      });
    },
  };
}

async function readFields(
  tx: ReadTx<MailScope>,
  mailID: string,
): Promise<readonly DescriptionField[]> {
  const mail = await readMail(tx, mailID);

  return mail === null
    ? []
    : [
        { label: 'From', value: mail.words.from },
        { label: 'Subject', value: mail.words.subject },
      ];
}
