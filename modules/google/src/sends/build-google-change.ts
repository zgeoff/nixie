import { field } from '@heynixie/kernel';
import type {
  Description,
  Effect,
  InvalidInput,
  Operation,
  ProbeResult,
  WriteTx,
} from '@heynixie/kernel';
import { z } from 'zod';
import type { CallContext } from '../accounts/make-account-caller.ts';
import { readIsOffered } from '../accounts/read-is-offered.ts';
import { writeFailedCall } from '../accounts/write-failed-call.ts';
import { ACCOUNT_SUBJECT_TYPE, APIS_ORIGIN } from '../constants.ts';
import type { Account, AccountID, GoogleScope, Permission } from '../types.ts';
import { makeAskGoogle } from '../wire/make-ask-google.ts';
import { buildMark } from './build-mark.ts';
import { changeRefusal } from './change-refusal.ts';
import type { ChangeRefusal, ItemRefusal } from './change-refusal.ts';
import {
  CHANGE_TRIES,
  ONLY_ACCOUNT_WORDS,
  REQUEST_LIMIT_MS,
  SETTLES_WITHIN_MS,
  WAIT_MS,
} from './constants.ts';
import { describeChangeRefusal } from './describe-change-refusal.ts';
import { makeSilences } from './make-silences.ts';
import { readSettled } from './read-settled.ts';
import type { SettledAsk } from './read-settled.ts';
import { settledItem } from './settled-item.ts';
import type { SettledItem } from './settled-item.ts';
import { toChangeError } from './to-change-error.ts';
import type { GoogleLine, ServiceDeps } from './types.ts';

const ADDRESS_KIND = 'address';

interface ChangeInput {
  readonly accountID?: string | undefined;
}

export interface AskedChange<Input> {
  readonly input: Input;
  readonly account: Pick<Account, 'address'>;

  // The saved copy of the item that the call names, or null for a call that names none.
  readonly item: SettledItem | null;
}

// What a change will do, once it is known that it can.
interface PlannedChange<Plan> {
  readonly kind: 'planned';
  readonly plan: Plan;

  // Whom the change reaches, each in its one form. Google emails them, unless isEmailing is false.
  readonly destinations: readonly string[];
  readonly isEmailing?: false;
  readonly effect: Effect;
  readonly undoable: boolean;
}

type ChangePlan<Plan> =
  | PlannedChange<Plan>
  | InvalidInput
  | { readonly kind: 'refused'; readonly refusal: ItemRefusal };

interface LookLine extends GoogleLine {
  // What this change leaves on the item, the same for each attempt.
  readonly mark: string;
}

export interface ChangeLine extends LookLine {
  // Whom the rules let the attempt reach.
  readonly destinations: readonly string[];
}

interface RecordedChange<Plan> {
  readonly accountID: AccountID;
  readonly item: SettledItem | null;
  readonly plan: Plan;
}

interface GoogleChange<Input extends ChangeInput, Output, Plan, Sent> {
  readonly toolName: string;
  readonly description: string;
  readonly input: z.ZodType<Input>;
  readonly content: readonly (keyof Input & string)[];
  readonly output: z.ZodType<Output>;
  readonly effects: readonly Effect[];
  readonly permission: Permission;
  readonly contacts?: readonly string[];

  // The item that the call names. Left out, a call names none.
  readonly pickItemID?: (input: Input) => string;
  readonly planChange: (asked: AskedChange<Input>) => ChangePlan<Plan>;
  readonly planSchema: z.ZodType<Plan>;

  // zone is the one whose clock the card's times are on.
  readonly describe: (
    asked: AskedChange<Input>,
    planned: PlannedChange<Plan>,
    zone: string,
  ) => Description;

  // The words of a card that can't be drawn, because the item or the account went.
  readonly sentence: string;
  readonly attempt: (plan: Plan, line: ChangeLine) => Promise<Sent>;

  // How long a request may hear nothing, and how long Google has to show the change before nixie looks for
  // it: REQUEST_LIMIT_MS and SETTLES_WITHIN_MS when left out.
  readonly timeLimitMs?: number;
  readonly settlesWithinMs?: number;

  // What an attempt whose answer was lost left at Google, or null when it shows nothing. It only reads.
  // ask: no look can tell, so you are asked at once.
  readonly readLanded: 'ask' | ((plan: Plan, line: LookLine) => Promise<Sent | null>);
  readonly record: (
    tx: WriteTx<GoogleScope>,
    asked: RecordedChange<Plan>,
    sent: Sent,
  ) => Promise<Output>;
}

interface ChangeIntent<Plan> extends RecordedChange<Plan> {
  readonly address: string;
  readonly isEmailing: boolean;
}

interface SendContext extends CallContext {
  readonly key: string;
}

// A change in one of the account's services. check, impact, the card and apply all work from one plan,
// so what is judged is what goes out.
export function buildGoogleChange<Input extends ChangeInput, Output, Plan, Sent>(
  deps: ServiceDeps,
  spec: GoogleChange<Input, Output, Plan, Sent>,
): Operation<GoogleScope, Input, Output, ChangeRefusal, undefined, ChangeIntent<Plan>, Sent> {
  const readLanded = spec.readLanded;
  const silences = makeSilences();

  const plan = (asked: AskedChange<Input>) => {
    const planned = spec.planChange(asked);

    return planned.kind === 'planned' ? { kind: 'planned' as const, asked, planned } : planned;
  };

  const readPlan = async (
    tx: Parameters<typeof readSettled>[0],
    input: Input,
    use: Pick<SettledAsk, 'isChange' | 'onlyUses'>,
  ) => {
    const settled = await readSettled(tx, {
      accountID: input.accountID,
      itemID: spec.pickItemID?.(input) ?? null,
      permission: spec.permission,
      ...use,
    });

    if (settled.kind === 'refused') {
      return settled;
    }

    const read = plan({ input, account: settled.account, item: settled.item });

    return read.kind === 'planned' ? { ...read, account: settled.account } : read;
  };

  const openLine = async (intent: ChangeIntent<Plan>, context: SendContext): Promise<LookLine> => ({
    accountID: intent.accountID,
    address: intent.address,
    ask: makeAskGoogle(deps.callAccount, context, intent.accountID),
    read: context.read,
    signal: context.signal,
    mark: await context.read((tx) => Promise.resolve(buildMark(tx, context.key))),
  });

  const probeOffered = (tx: Parameters<typeof readIsOffered>[0]): Promise<boolean> =>
    readIsOffered(tx, spec.permission);

  return {
    toolName: spec.toolName,
    description: spec.description,
    input: spec.input,
    content: spec.content,
    output: spec.output,
    effects: spec.effects,
    refusal: changeRefusal,
    describeRefusal: (refusal) => describeChangeRefusal(refusal, deps.ownerName),
    isOffered: probeOffered,
    check: async (input, tx) => {
      const read = await readPlan(tx, input, { isChange: true, onlyUses: tx.action.onlyUses });

      return read.kind === 'planned' ? undefined : read;
    },
    impact: async (input, tx) => {
      const read = await readPlan(tx, input, { isChange: true, onlyUses: tx.action.onlyUses });

      if (read.kind !== 'planned') {
        return {
          changesData: true,
          undoable: false,
          destinations: [],
          widensAccess: false,
          uses: [],
          price: 0,
        };
      }

      return {
        changesData: true,
        undoable: read.planned.undoable,
        destinations: read.planned.destinations.map((id) => ({ kind: ADDRESS_KIND, id })),
        widensAccess: false,
        contacts: spec.contacts ?? [APIS_ORIGIN],
        uses: [{ type: ACCOUNT_SUBJECT_TYPE, id: read.account.accountID }],
        price: 0,
        effects: [read.planned.effect],
      };
    },
    describe: async (input, tx) => {
      // Drawing a card changes nothing, so a sign-in that ended meanwhile hides none of the change.
      const read = await readPlan(tx, input, { isChange: false, onlyUses: [] });

      // A card can't tell which accounts the work may use, so with several it says that there is one.
      const shown =
        read.kind === 'refused' && read.refusal.kind === 'choose-account'
          ? plan({ input, account: { address: ONLY_ACCOUNT_WORDS }, item: null })
          : read;

      if (shown.kind !== 'planned') {
        return { sentence: spec.sentence, fields: [] };
      }

      const zone = await deps.readZone(tx.wired);

      const description = spec.describe(shown.asked, shown.planned, zone);
      const version = shown.asked.item?.version;

      return {
        ...description,
        fields: [...description.fields, { label: 'Account', value: shown.asked.account.address }],
        ...(version === undefined ? {} : { basis: version }),
      };
    },
    apply: async (tx, input) => {
      const read = await readPlan(tx, input, { isChange: true, onlyUses: tx.action.onlyUses });

      if (read.kind === 'invalid') {
        throw new Error(
          `the input of ${spec.toolName} went wrong after its check: ${read.message}`,
        );
      }

      return read.kind === 'refused'
        ? read
        : tx.send({
            accountID: read.account.accountID,
            address: read.account.address,
            item: read.asked.item,
            plan: read.planned.plan,
            isEmailing: read.planned.isEmailing ?? read.planned.destinations.length > 0,
          });
    },
    send: {
      intent: z.object({
        accountID: field.id(ACCOUNT_SUBJECT_TYPE),
        address: z.string(),
        item: settledItem.nullable(),
        plan: spec.planSchema,
        isEmailing: z.boolean(),
      }),

      // Google emails people about a repeat too, so nixie looks before it writes again.
      retry: { kind: 'never' },
      timeLimitMs: spec.timeLimitMs ?? REQUEST_LIMIT_MS,
      settlesWithinMs: spec.settlesWithinMs ?? SETTLES_WITHIN_MS,
      tries: () => CHANGE_TRIES,
      waitMs: WAIT_MS,
      whenUnknown: 'ask',
      attempt: async (intent, context) => {
        const line = await openLine(intent, context);

        // The rest are the sites that the attempt may contact.
        const destinations = context.destinations
          .filter((destination) => destination.kind === ADDRESS_KIND)
          .map((destination) => destination.id);

        try {
          return await spec.attempt(intent.plan, { ...line, destinations });
        } catch (error) {
          const failure = toChangeError(error, intent.accountID, deps.ownerName);

          silences.addFailure(context.key, failure);
          throw failure;
        }
      },
      ...(readLanded === 'ask'
        ? {}
        : {
            probe: async (intent, context): Promise<ProbeResult<Sent>> => {
              if (context.isRestored) {
                return { kind: 'unknown' };
              }

              const line = await openLine(intent, context);
              const landed = await readLanded(intent.plan, line);

              if (landed !== null) {
                return { kind: 'landed', sent: landed };
              }

              // An email may be out although the change doesn't show, so only you can say.
              return intent.isEmailing
                ? { kind: 'unknown' }
                : { kind: silences.pickAnswer(context.key, context.attempt) };
            },
          }),
      record: async (tx, intent, outcome) => {
        const sent = outcome.kind === 'done' ? outcome.sent : null;

        if (outcome.kind !== 'done') {
          await writeFailedCall(tx, intent.accountID);
        }

        return sent === null
          ? undefined
          : { kind: 'done', value: await spec.record(tx, intent, sent) };
      },
    },
  };
}
