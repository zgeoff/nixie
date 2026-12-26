import { done, field, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { mailAddress } from '../addresses/mail-address.ts';
import { DISCONNECTED_HOLD, MAILBOX_KINDS, MAILBOX_SUBJECT_TYPE } from '../constants.ts';
import { readKnownMailboxes, readMailbox } from '../state/read-mailbox.ts';
import { toMailboxID } from '../state/to-mailbox-id.ts';
import type { MailHost, MailScope, MailTokens } from '../types.ts';

// The log keeps no input that breaks the schema, so a token pasted in another box leaves no trace.
const connectInput = z.strictObject({
  address: mailAddress.describe("The mailbox's own address, such as nixie@example.org."),
  token: z
    .string()
    .min(8)
    .regex(/^[!-~]+$/u, 'paste the token alone, with no space or line break in it')
    .describe('A token of the mail service that can read and send its mail.'),
});

const connectOutput = z.object({ mailboxID: field.id(MAILBOX_SUBJECT_TYPE) });
const otherMailbox = z.object({ kind: z.literal('other-mailbox'), address: z.string() });

type OtherMailbox = z.output<typeof otherMailbox>;

// Keeps the token with no request, and the poll goes out right after. The service is in the contacts, so
// this action stands in for your answer when the poll goes there.
export function buildConnectMailbox(
  host: Pick<MailHost, 'origins' | 'hostSuffixes'>,
  tokens: Pick<MailTokens, 'put'>,
): Operation<
  MailScope,
  z.output<typeof connectInput>,
  z.output<typeof connectOutput>,
  OtherMailbox
> {
  return {
    description:
      "Connects the assistant's own mailbox with a token of its mail service, so the assistant can send and read mail. The mailbox that is connected already takes the new token.",
    input: connectInput,
    output: connectOutput,
    refusal: otherMailbox,
    describeRefusal: (refusal) =>
      `${refusal.address} is connected. Disconnect it first, then connect another mailbox.`,
    secret: { input: ['token'] },
    check: async (asked, tx) => {
      const other = await readOtherMailbox(tx, asked.address);

      return other === null ? undefined : refuse(other);
    },
    impact: () => ({
      changesData: true,
      undoable: false,
      destinations: [],
      contacts: host.origins,
      widensAccess: true,
    }),
    describe: (asked) => ({
      sentence: `Connect the mailbox ${asked.address}`,
      fields: [{ label: 'Address', value: asked.address }],
    }),
    apply: async (tx, asked) => {
      // Another mailbox can have been connected while this one waited for an answer.
      const other = await readOtherMailbox(tx, asked.address);

      if (other !== null) {
        return refuse(other);
      }

      const connected = await readMailbox(tx);

      const kept = await tokens.put(tx, {
        value: asked.token,
        sites: {
          origins: host.origins,
          hostSuffixes: host.hostSuffixes,
          methods: ['GET', 'POST'],
          placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
        },
        ...(connected === null
          ? { label: "the token of the assistant's mailbox" }
          : { ref: connected.secretRef }),
      });

      const known = await readKnownMailboxes(tx);

      const same = known.find((mailbox) => mailbox.address === asked.address);

      // What waited on this mailbox goes on. A mail that waited on another one never goes from here, and its
      // card goes, because a yes to it would send the mail from this address.
      if (connected === null) {
        for (const mailbox of known) {
          const waitedOn = { type: MAILBOX_SUBJECT_TYPE, id: mailbox.mailboxID } as const;

          if (mailbox !== same) {
            await tx.withdrawQuestions(waitedOn);
          }

          await tx.release(waitedOn, DISCONNECTED_HOLD);
        }
      }

      const subject =
        same === undefined
          ? tx.newSubject(MAILBOX_SUBJECT_TYPE)
          : ({ type: MAILBOX_SUBJECT_TYPE, id: same.mailboxID } as const);

      await tx.append({
        kind: MAILBOX_KINDS.connected,
        subject,
        copies: [],
        clear: {
          secretRef: kept.ref,
          actionID: tx.action.id,

          // A service's clock may count whole seconds, so this second's mail counts as new.
          startsAtMs: same?.startsAtMs ?? Math.floor(tx.nowMs / 1000) * 1000,
        },
        payload: { address: asked.address },
      });

      return done({ mailboxID: toMailboxID(subject.id) });
    },
  };
}

// Why the mailbox can't be connected: another one is, and it is that one.
async function readOtherMailbox(
  tx: ReadTx<MailScope>,
  address: string,
): Promise<OtherMailbox | null> {
  const connected = await readMailbox(tx);

  return connected === null || connected.address === address
    ? null
    : { kind: 'other-mailbox', address: connected.address };
}
