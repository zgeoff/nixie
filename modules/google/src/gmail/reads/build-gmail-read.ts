import { SendRefusedError, refuse } from '@heynixie/kernel';
import type { AttemptContext, Operation, WriteTx, done } from '@heynixie/kernel';
import { z } from 'zod';
import type { CallAccount } from '../../accounts/make-account-caller.ts';
import { readAccountChoice } from '../../accounts/read-account-choice.ts';
import { writeFailedCall } from '../../accounts/write-failed-call.ts';
import {
  ACCOUNT_KINDS,
  ACCOUNT_SUBJECT_TYPE,
  GMAIL_ORIGIN,
  READS_ACCOUNTS,
  SEEN_KIND,
} from '../../constants.ts';
import { readSeen } from '../../items/read-seen.ts';
import { accountIDSchema } from '../../state/account-id-schema.ts';
import type { GoogleOptions, GoogleScope } from '../../types.ts';
import { createGmail } from '../../wire/gmail/create-gmail.ts';
import type { Gmail } from '../../wire/gmail/create-gmail.ts';
import { GoogleAnswerError } from '../../wire/google-answer-error.ts';
import { SignInEndedError } from '../../wire/sign-in-ended-error.ts';
import { toRefusedError } from '../../wire/to-refused-error.ts';
import { describeGmailRefusal, gmailRefusal } from '../gmail-refusal.ts';
import type { GmailRefusal } from '../gmail-refusal.ts';
import { readHasGmail } from '../read-has-gmail.ts';

export interface GmailReadDeps {
  readonly options: Pick<GoogleOptions, 'ownerName'>;
  readonly callAccount: CallAccount;
}

interface ReadInput {
  readonly accountID?: string;
}

export interface ReadIntent<Input> {
  readonly accountID: string;

  // Google's ID of the item that the call names, or null for a call that names none.
  readonly googleID: string | null;

  // What led to the call, for the links of a text.
  readonly cause: readonly { readonly type: string; readonly id: string }[];
  readonly input: Input;
}

// What Google answered. A refusal is one that the attempt settled.
export type ReadEnd<Found> =
  | { readonly kind: 'found'; readonly found: Found }
  | { readonly kind: 'refused'; readonly refusal: GmailRefusal }
  | { readonly kind: 'signed-out' };

export interface ReadShape<Input extends ReadInput, Output, Found> {
  readonly toolName: string;
  readonly description: string;
  readonly input: z.ZodType<Input>;
  readonly output: z.ZodType<Output>;
  readonly sentence: string;

  // The item that the call names, by nixie's ID, or null.
  readonly pickItemID: (input: Input) => string | null;

  // Runs with no transaction open.
  readonly read: (
    gmail: Gmail,
    asked: ReadIntent<Input>,
    context: AttemptContext<GoogleScope>,
  ) => Promise<ReadEnd<Found>>;
  readonly record: (
    tx: WriteTx<GoogleScope>,
    asked: ReadIntent<Input>,
    found: Found,
  ) => Promise<ReturnType<typeof done<Output>> | ReturnType<typeof refuse<GmailRefusal>>>;
}

const subject = z.object({ type: z.string(), id: z.string() });

// A request that hears nothing for this long is given up on.
const TIME_LIMIT_MS = 20_000;

// One more try helps with a blip, and whoever asked still waits for it.
const TRIES = 2;

// Past two silent attempts and the wait between them, so the caller hears that no answer came.
const WAIT_MS = 90_000;

// A read of Gmail, which goes out as a send that does no harm twice and keeps what it showed.
export function buildGmailRead<Input extends ReadInput, Output, Found>(
  deps: GmailReadDeps,
  shape: ReadShape<Input, Output, Found>,
): Operation<
  GoogleScope,
  Input,
  Output,
  GmailRefusal,
  undefined,
  ReadIntent<Input>,
  ReadEnd<Found>
> {
  const intent: z.ZodType<ReadIntent<Input>> = z.object({
    accountID: z.string(),
    googleID: z.string().nullable(),
    cause: z.array(subject),
    input: shape.input,
  });

  const toAsk = (input: Input, action: Parameters<typeof readAccountChoice>[1]['onlyUses']) => {
    const itemID = shape.pickItemID(input);

    return {
      accountID: input.accountID,
      itemIDs: itemID === null ? [] : [itemID],
      permission: 'gmail' as const,
      isChange: false,
      onlyUses: action,
    };
  };

  return {
    toolName: shape.toolName,
    description: shape.description,
    input: shape.input,
    output: shape.output,
    refusal: gmailRefusal,
    describeRefusal: (refusal) => describeGmailRefusal(refusal, deps.options.ownerName),
    recordsUse: [SEEN_KIND, ACCOUNT_KINDS.callFailed],
    isOffered: readHasGmail,
    check: async (input, tx) => {
      const choice = await readAccountChoice(tx, toAsk(input, tx.action.onlyUses));

      return choice.kind === 'refused' ? refuse<GmailRefusal>(choice.refusal) : undefined;
    },
    impact: async (input, tx) => {
      const choice = await readAccountChoice(tx, toAsk(input, tx.action.onlyUses));

      return {
        ...READS_ACCOUNTS,
        contacts: [GMAIL_ORIGIN],
        uses:
          choice.kind === 'refused'
            ? []
            : [{ type: ACCOUNT_SUBJECT_TYPE, id: choice.account.accountID }],
      };
    },
    describe: () => ({ sentence: shape.sentence, fields: [] }),
    apply: async (tx, input) => {
      const choice = await readAccountChoice(tx, toAsk(input, tx.action.onlyUses));

      if (choice.kind === 'refused') {
        return refuse<GmailRefusal>(choice.refusal);
      }

      const itemID = shape.pickItemID(input);
      const item = itemID === null ? null : await readSeen(tx, itemID);

      return tx.send({
        accountID: choice.account.accountID,
        googleID: item?.googleID ?? null,
        cause: tx.action.cause.map((one) => ({ type: one.type, id: one.id })),
        input,
      });
    },
    send: {
      intent,
      retry: { kind: 'repeatable' },
      timeLimitMs: TIME_LIMIT_MS,
      tries: () => TRIES,
      waitMs: WAIT_MS,
      whenUnknown: 'fail',
      attempt: async (asked, context) => {
        try {
          return await shape.read(
            createGmail(deps.callAccount, context, asked.accountID),
            asked,
            context,
          );
        } catch (error) {
          return toReadEnd(error);
        }
      },
      record: async (tx, asked, outcome) => {
        const end = outcome.kind === 'done' ? outcome.sent : null;

        if (end?.kind === 'found') {
          return shape.record(tx, asked, end.found);
        }

        if (end?.kind === 'refused') {
          return refuse(end.refusal);
        }

        await writeFailedCall(tx, asked.accountID);

        return end === null
          ? undefined
          : refuse<GmailRefusal>({
              kind: 'sign-in-again',
              accountID: accountIDSchema.parse(asked.accountID),
            });
      },
    },
  };
}

// The longest wait that Google may ask for with whoever asked still waiting.
const LONGEST_WAIT_MS = 30_000;

// Throws for what a caller can only hear as a failure.
function toReadEnd(error: unknown): Exclude<ReadEnd<never>, { kind: 'found' }> {
  if (error instanceof SignInEndedError) {
    return { kind: 'signed-out' };
  }

  if (error instanceof SendRefusedError && (error.retryAfterMs ?? 0) > LONGEST_WAIT_MS) {
    throw new SendRefusedError(error.message, {
      changed: 'nothing',
      retryAfterMs: error.retryAfterMs ?? 0,
    });
  }

  if (!(error instanceof GoogleAnswerError)) {
    throw error;
  }

  if (error.isMissing) {
    return { kind: 'refused', refusal: { kind: 'gone' } };
  }

  throw toRefusedError(error.reply);
}
