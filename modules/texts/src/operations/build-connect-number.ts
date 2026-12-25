import { done, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { NUMBER_KINDS, NUMBER_SUBJECT_TYPE } from '../constants.ts';
import { phoneNumber } from '../numbers/phone-number.ts';
import { readNumber } from '../state/read-number.ts';
import type { ProviderKeys, TextProvider, TextsScope } from '../types.ts';

const MIN_SECRET_CHARS = 8;
const connectOutput = z.object({ number: z.string() });
const otherNumber = z.object({ kind: z.literal('other-number'), number: z.string() });

export interface ConnectInput {
  readonly number: string;
  readonly accountID: string;
  readonly keyID: string;
  readonly keySecret: string;
}

// Keeps the key with no request, and the poll goes out right after. The provider is in the contacts, so
// this action stands in for your answer when the poll goes there.
export function buildConnectNumber(
  provider: TextProvider,
  keys: Pick<ProviderKeys, 'put'>,
): Operation<TextsScope, ConnectInput, z.infer<typeof connectOutput>, z.infer<typeof otherNumber>> {
  // The log keeps no input that breaks the schema, so a secret pasted in another box leaves no trace.
  const input = z.strictObject({
    number: phoneNumber.describe("The assistant's own number, such as +15550100002."),
    accountID: z
      .string()
      .regex(provider.forms.accountID.pattern, provider.forms.accountID.hint)
      .describe("The ID of the provider's account."),
    keyID: z
      .string()
      .regex(provider.forms.keyID.pattern, provider.forms.keyID.hint)
      .describe('The ID of an API key of that account.'),
    keySecret: z
      .string()
      .min(MIN_SECRET_CHARS)
      .regex(/^[!-~]+$/u, 'paste the secret alone, with no space or line break in it')
      .describe('The secret of that API key.'),
  });

  return {
    description:
      "Connects the assistant's own phone number with an API key of its provider, so the assistant can send and read texts. The number that is connected already takes the new key.",
    input,
    output: connectOutput,
    refusal: otherNumber,
    describeRefusal: (refusal) =>
      `${refusal.number} is connected. Disconnect it first, then connect another number.`,
    secret: { input: ['keySecret'] },
    check: async (asked, tx) => {
      const other = await readOtherNumber(tx, asked.number);

      return other === null ? undefined : refuse(other);
    },
    impact: () => ({
      changesData: true,
      undoable: false,
      destinations: [],
      contacts: [provider.origin],
      widensAccess: true,
    }),
    describe: (asked) => ({
      sentence: `Connect the phone number ${asked.number}`,
      fields: [
        { label: 'Number', value: asked.number },
        { label: 'Account', value: asked.accountID },
        { label: 'API key', value: asked.keyID },
      ],
    }),
    apply: async (tx, asked) => {
      // Another number can have been connected while this one waited for an answer.
      const other = await readOtherNumber(tx, asked.number);

      if (other !== null) {
        return refuse(other);
      }

      const connected = await readNumber(tx);

      const secret = {
        value: asked.keySecret,
        sites: provider.placeKey({ accountID: asked.accountID, keyID: asked.keyID }),
      };

      const named =
        connected === null
          ? { ...secret, label: "the key of the assistant's phone number" }
          : { ...secret, ref: connected.secretRef };

      const kept = await keys.put(tx, named);

      const subject =
        connected === null
          ? tx.newSubject(NUMBER_SUBJECT_TYPE)
          : ({ type: NUMBER_SUBJECT_TYPE, id: connected.numberID } as const);

      await tx.append({
        kind: NUMBER_KINDS.connected,
        subject,
        clear: {
          secretRef: kept.ref,
          actionID: tx.action.id,

          // The provider's clock counts whole seconds, so this second's texts count as new.
          startsAtMs: connected?.startsAtMs ?? toWholeSecond(tx.nowMs),
        },
        payload: { number: asked.number, accountID: asked.accountID },
        copies: [],
      });

      return done({ number: asked.number });
    },
  };
}

// Why the number can't be connected: another one is, and it is that one.
async function readOtherNumber(
  tx: ReadTx<TextsScope>,
  number: string,
): Promise<z.infer<typeof otherNumber> | null> {
  const connected = await readNumber(tx);

  return connected === null || connected.number === number
    ? null
    : { kind: 'other-number', number: connected.number };
}

function toWholeSecond(atMs: number): number {
  return Math.floor(atMs / 1000) * 1000;
}
