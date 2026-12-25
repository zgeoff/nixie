import { SendRefusedError, done, field, refuse } from '@heynixie/kernel';
import type { Operation, ProbeResult, ReadTx, WriteTx } from '@heynixie/kernel';
import { z } from 'zod';
import { NUMBER_SUBJECT_TYPE, TEXT_KINDS, TEXT_SUBJECT_TYPE } from '../constants.ts';
import { phoneNumber } from '../numbers/phone-number.ts';
import { readHasNumber } from '../state/read-has-number.ts';
import { readNumber } from '../state/read-number.ts';
import type { ConnectedNumber, ProviderKeys, TextsOptions, TextsScope } from '../types.ts';
import { countCharacters } from './count-characters.ts';
import { NO_NUMBER_WORDS, noNumber } from './no-number.ts';
import { pickSentText } from './pick-sent-text.ts';
import { readHasTwin } from './read-has-twin.ts';
import { writeSendBegan } from './write-send-began.ts';
import { writeSendEnded } from './write-send-ended.ts';

const MAX_CHARACTERS = 640;

export const sendInput = z.strictObject({
  to: phoneNumber.describe(
    'The number to text, as a plus, the country code and the digits, such as +15550100001.',
  ),
  body: z
    .string()
    .regex(/\S/u, 'write the words to send')
    .refine((body) => countCharacters(body) <= MAX_CHARACTERS, {
      error: `use up to ${String(MAX_CHARACTERS)} characters`,
    })
    .describe(
      'The words to send, up to 640 characters, where an emoji counts as 1, such as "Running 10 minutes late".',
    ),
});

const sendOutput = z.object({ textID: field.id(TEXT_SUBJECT_TYPE) });

// numberID is the number that was connected when the action applied, so a text never leaves from
// another one.
const sendIntent = z.object({
  actionID: z.string(),
  numberID: z.string(),
  to: z.string(),
  body: z.string(),
});

type SendIntent = z.infer<typeof sendIntent>;

interface SentByProvider {
  readonly providerID: string;
}

// An attempt that hears nothing for this long is given up on.
const ATTEMPT_LIMIT_MS = 15_000;

// The provider shows a text at once. A look that comes too soon finds nothing and asks you, and it
// never sends the text again.
const SETTLES_WITHIN_MS = 10_000;

// A caller that waits no longer hears the rest as a late result.
const WAIT_MS = 10_000;

// How long after your yes, or after the request when no card was needed, a text may still go.
const SEND_WITHIN_MS = 24 * 60 * 60_000;

export function buildSendText(
  options: Pick<TextsOptions, 'provider'>,
  keys: Pick<ProviderKeys, 'seal'>,
): Operation<
  TextsScope,
  z.infer<typeof sendInput>,
  z.infer<typeof sendOutput>,
  z.infer<typeof noNumber>,
  undefined,
  SendIntent,
  SentByProvider
> {
  const provider = options.provider;

  return {
    description:
      'Sends a text from your own phone number to one number, and returns the ID of the text. Use it when {{ owner.name }} asks you to text someone, or to answer a text. It refuses while no number is connected.',
    input: sendInput,
    output: sendOutput,
    refusal: noNumber,
    describeRefusal: () => NO_NUMBER_WORDS,
    content: ['body'],
    isOffered: readHasNumber,
    check: async (_input, tx) => {
      const hasNumber = await readHasNumber(tx);

      return hasNumber ? undefined : refuse({ kind: 'no-number' as const });
    },
    impact: async (input, tx) => {
      const number = await readNumber(tx);

      return {
        changesData: true,
        undoable: false,
        destinations: [{ kind: 'phone-number', id: input.to }],
        contacts: [provider.origin],
        widensAccess: false,
        uses: number === null ? [] : [{ type: NUMBER_SUBJECT_TYPE, id: number.numberID }],

        // The provider bills the account that you connected, and nixie doesn't learn how much.
        price: null,
      };
    },
    describe: (input) => ({
      sentence: `Send a text to ${input.to}`,
      fields: [
        { label: 'To', value: input.to },
        { label: 'Text', value: input.body, edit: { kind: 'text', path: ['body'] } },
      ],
      approveLabel: 'Send',
    }),
    apply: async (tx, input) => {
      const number = await readNumber(tx);

      return number === null
        ? refuse({ kind: 'no-number' as const })
        : tx.send({
            actionID: tx.action.id,
            numberID: number.numberID,
            to: input.to,
            body: input.body,
          });
    },
    send: {
      intent: sendIntent,

      // The provider can't tell a repeat from a second text.
      retry: { kind: 'never' },
      timeLimitMs: ATTEMPT_LIMIT_MS,
      settlesWithinMs: SETTLES_WITHIN_MS,
      waitMs: WAIT_MS,
      startBeforeMs: (_intent, times) => (times.approvedAtMs ?? times.queuedAtMs) + SEND_WITHIN_MS,
      attempt: async (intent, context) => {
        const number = await context.read((tx) => readSendingNumber(tx, intent));

        if (number === null) {
          throw new SendRefusedError('the number that it was to go from is no longer connected', {
            changed: 'nothing',
          });
        }

        await context.write((tx) => writeSendBegan(tx, intent));

        return provider.sendText(
          { ...context, secret: keys.seal(number.secretRef), accountID: number.accountID },
          { from: number.number, to: intent.to, body: intent.body },
        );
      },
      probe: async (intent, context): Promise<ProbeResult<SentByProvider>> => {
        const startedAtMs = context.times.startedAtMs;

        // An old copy of the store knows nothing of the sends that came after it.
        if (context.isRestored || startedAtMs === null) {
          return { kind: 'unknown' };
        }

        const number = await context.read((tx) => readSendingNumber(tx, intent));
        const hadTwin = await context.read((tx) => readHasTwin(tx, intent));

        if (number === null || hadTwin) {
          return { kind: 'unknown' };
        }

        const found = await provider.readSentTexts(
          { ...context, secret: keys.seal(number.secretRef), accountID: number.accountID },
          { from: number.number, to: intent.to, body: intent.body },
          startedAtMs,
        );

        // Again after the look, because the text that it found can belong to a send that began meanwhile.
        const hasTwin = await context.read((tx) => readHasTwin(tx, intent));

        const sent = pickSentText(found, startedAtMs);

        return hasTwin || sent === null
          ? { kind: 'unknown' }
          : { kind: 'landed', sent: { providerID: sent.providerID } };
      },
      foundID: (sent) => sent.providerID,
      record: async (tx, intent, outcome) => {
        await writeSendEnded(tx, intent.actionID);

        return outcome.kind === 'done'
          ? writeSentText(tx, intent, outcome.sent?.providerID ?? null)
          : undefined;
      },
    },
  };
}

// null once the number that the text was to go from is disconnected.
async function readSendingNumber(
  tx: ReadTx<TextsScope>,
  intent: SendIntent,
): Promise<ConnectedNumber | null> {
  const number = await readNumber(tx);

  return number?.numberID === intent.numberID ? number : null;
}

async function writeSentText(
  tx: WriteTx<TextsScope>,
  intent: SendIntent,

  // null for a text that you said went, which nobody can name.
  providerID: string | null,
) {
  const subject = tx.newSubject(TEXT_SUBJECT_TYPE);

  await tx.append({
    kind: TEXT_KINDS.sent,
    subject,
    clear: { providerID, sentAtMs: tx.nowMs },
    payload: { to: intent.to, body: intent.body },
    copies: [],
  });

  return done({ textID: subject.id });
}
