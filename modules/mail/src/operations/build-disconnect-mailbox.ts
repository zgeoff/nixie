import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { DISCONNECTED_HOLD, MAILBOX_KINDS, MAILBOX_SUBJECT_TYPE } from '../constants.ts';
import { readHasMailbox, readMailbox } from '../state/read-mailbox.ts';
import type { MailScope, MailTokens } from '../types.ts';
import { describeMailRefusal, mailRefusal, refuseMail } from './refuse-mail.ts';
import type { MailRefusal } from './refuse-mail.ts';

const disconnectInput = z.strictObject({});

// The token goes in this commit. A mail that still waits then waits for the same mailbox to come back.
export function buildDisconnectMailbox(
  tokens: Pick<MailTokens, 'remove'>,
): Operation<MailScope, z.output<typeof disconnectInput>, null, MailRefusal> {
  return {
    description:
      "Disconnects the assistant's mailbox, and erases its token. The mail that nixie holds stays, and a mail that waits to go out waits until you connect the same address again.",
    input: disconnectInput,
    output: z.null(),
    refusal: mailRefusal,
    describeRefusal: describeMailRefusal,
    check: async (_input, tx) => {
      const hasMailbox = await readHasMailbox(tx);

      return hasMailbox ? undefined : refuseMail('no-mailbox');
    },
    impact: () => ({
      changesData: true,
      undoable: false,
      destinations: [],
      contacts: [],
      widensAccess: false,
    }),
    describe: async (_input, tx) => {
      const mailbox = await readMailbox(tx);

      return {
        sentence: 'Disconnect the mailbox',
        fields: mailbox === null ? [] : [{ label: 'Address', value: mailbox.address }],
      };
    },
    apply: async (tx) => {
      const mailbox = await readMailbox(tx);

      if (mailbox === null) {
        return refuseMail('no-mailbox');
      }

      const subject = { type: MAILBOX_SUBJECT_TYPE, id: mailbox.mailboxID } as const;

      await tokens.remove(tx, mailbox.secretRef);
      await tx.append({ kind: MAILBOX_KINDS.disconnected, subject });
      await tx.hold(subject, DISCONNECTED_HOLD);

      return done(null);
    },
  };
}
