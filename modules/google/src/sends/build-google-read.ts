import { SendRefusedError, field, refuse } from '@heynixie/kernel';
import type { ActionOrigin, Description, Operation, WriteTx, done } from '@heynixie/kernel';
import { z } from 'zod';
import { accountRefusal } from '../accounts/account-refusal.ts';
import type { AccountRefusal } from '../accounts/account-refusal.ts';
import { describeAccountRefusal } from '../accounts/describe-account-refusal.ts';
import type { CallContext } from '../accounts/make-account-caller.ts';
import { readIsOffered } from '../accounts/read-is-offered.ts';
import { ACCOUNT_SUBJECT_TYPE, APIS_ORIGIN, READS_ACCOUNTS, SEEN_KIND } from '../constants.ts';
import type { AccountID, GoogleScope, Permission } from '../types.ts';
import { GoogleAnswerError } from '../wire/google-answer-error.ts';
import { makeAskGoogle } from '../wire/make-ask-google.ts';
import { SignInEndedError } from '../wire/sign-in-ended-error.ts';
import { toRefusedError } from '../wire/to-refused-error.ts';
import { LONGEST_MAIL_WAIT_MS, READ_LIMIT_MS, READ_TRIES, WAIT_MS } from './constants.ts';
import { readSettled } from './read-settled.ts';
import type { SettledAsk } from './read-settled.ts';
import { settledItem } from './settled-item.ts';
import type { SettledItem } from './settled-item.ts';
import type { GoogleLine, ServiceDeps } from './types.ts';

export type ReadDeps = Pick<ServiceDeps, 'ownerName' | 'callAccount'>;

interface ReadInput {
  readonly accountID?: string | undefined;
}

interface AskedRead<Input> {
  readonly input: Input;

  // The saved copy of the item that the call names, or null for a call that names none.
  readonly item: SettledItem | null;
}

interface RecordedRead<Input> extends AskedRead<Input> {
  readonly accountID: AccountID;
}

export interface ReadLine extends GoogleLine, Pick<CallContext, 'network'> {
  // Who reads, and what led to it.
  readonly action: ActionOrigin;
}

interface GoogleRead<Input extends ReadInput, Output, Found> {
  readonly toolName: string;
  readonly description: string;
  readonly input: z.ZodType<Input>;
  readonly output: z.ZodType<Output>;
  readonly permission: Permission;
  readonly contacts?: readonly string[];

  // The item that the call names, or null for none. Left out, a call names none.
  readonly pickItemID?: (input: Input) => string | null;
  readonly describe: (input: Input, item: SettledItem | null) => Description;
  readonly read: (asked: AskedRead<Input>, line: ReadLine) => Promise<Found>;

  // Keeps what the assistant now sees, and gives the result.
  readonly record: (
    tx: WriteTx<GoogleScope>,
    asked: RecordedRead<Input>,
    found: Found,
  ) => Promise<ReturnType<typeof done<Output>> | ReturnType<typeof refuse<AccountRefusal>>>;
}

type ReadEnd<Found> =
  | { readonly kind: 'found'; readonly found: Found }
  | { readonly kind: 'sign-in-ended' };

interface ReadIntent<Input> extends RecordedRead<Input> {
  readonly address: string;
}

// A read of one of the account's services. When Google stays silent, the caller hears that no answer
// came.
export function buildGoogleRead<Input extends ReadInput, Output, Found>(
  deps: ReadDeps,
  spec: GoogleRead<Input, Output, Found>,
): Operation<
  GoogleScope,
  Input,
  Output,
  AccountRefusal,
  undefined,
  ReadIntent<Input>,
  ReadEnd<Found>
> {
  // A rule reads no argument of a mail read, such as the words of a search.
  const isMail = spec.permission === 'gmail';

  const toAsk = (input: Input, onlyUses: SettledAsk['onlyUses']): SettledAsk => ({
    accountID: input.accountID,
    itemID: spec.pickItemID?.(input) ?? null,
    permission: spec.permission,
    isChange: false,
    onlyUses,
  });

  const probeOffered = (tx: Parameters<typeof readIsOffered>[0]): Promise<boolean> =>
    readIsOffered(tx, spec.permission);

  return {
    toolName: spec.toolName,
    description: spec.description,
    input: spec.input,
    output: spec.output,
    ...(isMail ? {} : { content: [] }),
    refusal: accountRefusal,
    describeRefusal: (refusal) => describeAccountRefusal(refusal, deps.ownerName),
    recordsUse: [SEEN_KIND],
    isOffered: probeOffered,
    check: async (input, tx) => {
      const settled = await readSettled(tx, toAsk(input, tx.action.onlyUses));

      return settled.kind === 'refused' ? settled : undefined;
    },
    impact: async (input, tx) => {
      const settled = await readSettled(tx, toAsk(input, tx.action.onlyUses));

      return settled.kind === 'refused'
        ? READS_ACCOUNTS
        : {
            ...READS_ACCOUNTS,
            contacts: spec.contacts ?? [APIS_ORIGIN],
            uses: [{ type: ACCOUNT_SUBJECT_TYPE, id: settled.account.accountID }],
          };
    },
    describe: async (input, tx) => {
      const settled = await readSettled(tx, toAsk(input, []));

      if (settled.kind === 'refused') {
        return spec.describe(input, null);
      }

      const description = spec.describe(input, settled.item);

      return {
        ...description,
        fields: [...description.fields, { label: 'Account', value: settled.account.address }],
      };
    },
    apply: async (tx, input) => {
      const settled = await readSettled(tx, toAsk(input, tx.action.onlyUses));

      return settled.kind === 'refused'
        ? settled
        : tx.send({
            accountID: settled.account.accountID,
            address: settled.account.address,
            input,
            item: settled.item,
          });
    },
    send: {
      intent: z.object({
        accountID: field.id(ACCOUNT_SUBJECT_TYPE),
        address: z.string(),
        input: spec.input,
        item: settledItem.nullable(),
      }),
      retry: { kind: 'repeatable' },
      whenUnknown: 'fail',
      timeLimitMs: READ_LIMIT_MS,
      tries: () => READ_TRIES,
      waitMs: WAIT_MS,
      attempt: async (intent, context) => {
        const ask = makeAskGoogle(deps.callAccount, context, intent.accountID);

        try {
          const found = await spec.read(intent, {
            accountID: intent.accountID,
            address: intent.address,
            ask,
            action: context.action,
            network: context.network,
            read: context.read,
            signal: context.signal,
          });

          return { kind: 'found', found };
        } catch (error) {
          if (error instanceof SignInEndedError) {
            return { kind: 'sign-in-ended' };
          }

          if (error instanceof GoogleAnswerError) {
            throw error.isMissing
              ? new SendRefusedError('Gmail no longer has this mail.', { changed: 'nothing' })
              : toRefusedError(error.reply);
          }

          if (
            isMail &&
            error instanceof SendRefusedError &&
            (error.retryAfterMs ?? 0) > LONGEST_MAIL_WAIT_MS
          ) {
            throw new SendRefusedError(error.message, {
              changed: 'nothing',
              retryAfterMs: error.retryAfterMs ?? 0,
            });
          }

          throw error;
        }
      },
      record: (tx, intent, outcome) => {
        const end = outcome.kind === 'done' ? outcome.sent : null;

        if (end?.kind === 'found') {
          return spec.record(tx, intent, end.found);
        }

        const refused =
          end === null
            ? undefined
            : refuse({ kind: 'sign-in-again' as const, accountID: intent.accountID });

        return Promise.resolve(refused);
      },
    },
  };
}
