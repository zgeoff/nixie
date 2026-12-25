import { done, field } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { MAILBOX_SUBJECT_TYPE, READS_MAIL } from '../constants.ts';
import { readMailbox } from '../state/read-mailbox.ts';
import { toMailboxID } from '../state/to-mailbox-id.ts';
import type { MailScope, MailTokens } from '../types.ts';

const mailboxInput = z.strictObject({});

const mailboxOutput = z
  .object({
    mailboxID: field.id(MAILBOX_SUBJECT_TYPE),
    address: z.string(),
    connectedAtMs: field.time(),

    // null for a token that nixie can't open.
    tokenFingerprint: z.string().nullable(),
  })
  .nullable();

// What the Mailbox page shows of the mailbox.
export function buildReadMailbox(
  tokens: Pick<MailTokens, 'list'>,
): Operation<MailScope, z.output<typeof mailboxInput>, z.output<typeof mailboxOutput>> {
  return {
    description:
      "Returns the address of the assistant's own mailbox, when it was connected and the fingerprint of its token, or null while none is connected.",
    input: mailboxInput,
    output: mailboxOutput,
    impact: () => READS_MAIL,
    describe: () => ({ sentence: 'Read which mailbox is connected', fields: [] }),
    apply: async (tx) => {
      const mailbox = await readMailbox(tx);

      if (mailbox === null) {
        return done(null);
      }

      const listed = await tokens.list(tx);

      const token = listed.kept.find((one) => one.ref === mailbox.secretRef);

      return done({
        mailboxID: toMailboxID(mailbox.mailboxID),
        address: mailbox.address,
        connectedAtMs: mailbox.connectedAtMs,
        tokenFingerprint: token?.fingerprint ?? null,
      });
    },
  };
}
