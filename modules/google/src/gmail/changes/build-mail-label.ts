import { SendRefusedError, done, field, refuse } from '@heynixie/kernel';
import type { ActionOrigin, Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { readAccountChoice } from '../../accounts/read-account-choice.ts';
import type { AccountChoice } from '../../accounts/read-account-choice.ts';
import { writeFailedCall } from '../../accounts/write-failed-call.ts';
import { ACCOUNT_SUBJECT_TYPE, GMAIL_ORIGIN } from '../../constants.ts';
import { readSeen } from '../../items/read-seen.ts';
import { accountIDInput } from '../../sends/account-id-input.ts';
import { toChangeError } from '../../sends/to-change-error.ts';
import { accountIDSchema } from '../../state/account-id-schema.ts';
import type { GoogleScope } from '../../types.ts';
import { createGmail } from '../../wire/gmail/create-gmail.ts';
import type { Gmail } from '../../wire/gmail/create-gmail.ts';
import { GoogleAnswerError } from '../../wire/google-answer-error.ts';
import { pickEarlierChange } from '../../wire/pick-earlier-change.ts';
import {
  CHANGE_LIMIT_MS,
  CHANGE_TRIES,
  CHANGE_WAIT_MS,
  LABEL_EFFECT,
  THREAD_SUBJECT_TYPE,
} from '../constants.ts';
import { describeGmailRefusal, gmailRefusal } from '../gmail-refusal.ts';
import type { GmailRefusal } from '../gmail-refusal.ts';
import { readHasGmail } from '../read-has-gmail.ts';
import type { SendDeps } from './build-send-operation.ts';

// Gmail's own labels that this tool leaves alone, because they send, hide or delete a mail.
const CLOSED_NAMES: ReadonlySet<string> = new Set(['TRASH', 'SPAM', 'SENT', 'DRAFT', 'DRAFTS']);

const label = z
  .string()
  .trim()
  .min(1)
  .max(225)
  .refine((name) => !CLOSED_NAMES.has(name.toUpperCase()), {
    error: 'this tool moves no mail to the trash, spam, sent or drafts',
  });

const labels = z.array(label).min(1).max(20).exactOptional();

const labelInput = z
  .strictObject({
    threadIDs: field
      .id(THREAD_SUBJECT_TYPE)
      .array()
      .min(1)
      .max(50)
      .describe('The IDs of 1 to 50 threads, as gmail_search returned them, such as ["gth_8s1d"].'),
    add: labels.describe(
      'The labels to put on, such as ["Receipts"]. STARRED, UNREAD, IMPORTANT and INBOX are Gmail\'s own. A label that does not exist yet is made.',
    ),
    remove: labels.describe(
      'The labels to take off. INBOX takes a thread out of the inbox, and UNREAD marks it as read.',
    ),
    accountID: accountIDInput,
  })
  .refine((input) => input.add !== undefined || input.remove !== undefined, {
    error: 'give labels to add or to remove',
  })
  .refine(
    (input) => {
      const added = new Set((input.add ?? []).map((name) => name.toLowerCase()));

      return (input.remove ?? []).every((name) => !added.has(name.toLowerCase()));
    },
    { error: 'a label can be added or removed, and not both' },
  );

type LabelInput = z.output<typeof labelInput>;

const labelOutput = z.object({
  accountID: field.id(ACCOUNT_SUBJECT_TYPE),
  threadIDs: field.id(THREAD_SUBJECT_TYPE).array(),
  createdLabels: z.string().array(),
});

const labelIntent = z.object({
  accountID: z.string(),
  threadIDs: z.array(z.string()),
  threadGoogleIDs: z.array(z.string()),
  add: z.array(z.string()),
  remove: z.array(z.string()),
});

type LabelIntent = z.output<typeof labelIntent>;

interface Labelled {
  readonly createdLabels: readonly string[];
}

// Puts labels on threads and takes them off, which does no harm twice.
export function buildMailLabel(
  deps: Pick<SendDeps, 'callAccount' | 'options'>,
): Operation<
  GoogleScope,
  LabelInput,
  z.output<typeof labelOutput>,
  GmailRefusal,
  undefined,
  LabelIntent,
  Labelled
> {
  const options = deps.options;

  return {
    toolName: 'gmail_label',
    description:
      "Puts labels on threads of {{ owner.name }}'s Gmail, or takes them off. Use it to sort, star, archive or mark mail as read or unread. To archive, remove INBOX. To mark as read, remove UNREAD. It deletes no mail. The result lists the labels that were made.",
    input: labelInput,
    output: labelOutput,
    refusal: gmailRefusal,
    describeRefusal: (refusal) => describeGmailRefusal(refusal, options.ownerName),
    content: ['add', 'remove'],
    effects: [LABEL_EFFECT],
    isOffered: readHasGmail,
    check: async (input, tx) => {
      const choice = await readChoice(tx, input);

      return choice.kind === 'refused' ? refuse<GmailRefusal>(choice.refusal) : undefined;
    },
    impact: async (input, tx) => {
      const choice = await readChoice(tx, input);

      return {
        changesData: true,
        undoable: true,
        widensAccess: false,
        destinations: [],
        contacts: [GMAIL_ORIGIN],
        uses:
          choice.kind === 'refused'
            ? []
            : [{ type: ACCOUNT_SUBJECT_TYPE, id: choice.account.accountID }],
        effects: [LABEL_EFFECT],
      };
    },
    describe: (input) => {
      const count = new Set(input.threadIDs).size;

      const threads = count === 1 ? 'one mail thread' : `${String(count)} mail threads`;

      return {
        sentence: `Change the labels of ${threads}`,
        fields: [
          ...(input.add === undefined ? [] : [{ label: 'Put on', value: input.add.join(', ') }]),
          ...(input.remove === undefined
            ? []
            : [{ label: 'Take off', value: input.remove.join(', ') }]),
        ],
      };
    },
    apply: async (tx, input) => {
      const choice = await readChoice(tx, input);

      if (choice.kind === 'refused') {
        return refuse<GmailRefusal>(choice.refusal);
      }

      const threadIDs = [...new Set(input.threadIDs)];
      const threadGoogleIDs: string[] = [];

      for (const threadID of threadIDs) {
        const thread = await readSeen(tx, threadID);

        if (thread?.type !== THREAD_SUBJECT_TYPE) {
          return refuse<GmailRefusal>({ kind: 'unknown-item' });
        }

        threadGoogleIDs.push(thread.googleID);
      }

      return tx.send({
        accountID: choice.account.accountID,
        threadIDs,
        threadGoogleIDs,
        add: input.add ?? [],
        remove: input.remove ?? [],
      });
    },
    send: {
      intent: labelIntent,
      retry: { kind: 'repeatable' },
      timeLimitMs: CHANGE_LIMIT_MS,
      tries: () => CHANGE_TRIES,
      waitMs: CHANGE_WAIT_MS,
      whenUnknown: 'fail',
      attempt: async (intent, context) => {
        try {
          const gmail = createGmail(deps.callAccount, context, intent.accountID);

          return await writeLabels(gmail, intent);
        } catch (error) {
          throw error instanceof GoogleAnswerError && error.isMissing
            ? new SendRefusedError(
                'Gmail no longer has one of these threads.',
                pickEarlierChange(error.reply.hasChanged),
              )
            : toChangeError(error, intent.accountID, options.ownerName);
        }
      },
      record: (tx, intent, outcome) => {
        if (outcome.kind !== 'done') {
          return writeFailedCall(tx, intent.accountID);
        }

        const labelled = done({
          accountID: accountIDSchema.parse(intent.accountID),
          threadIDs: labelOutput.shape.threadIDs.parse(intent.threadIDs),
          createdLabels: [...(outcome.sent?.createdLabels ?? [])],
        });

        return Promise.resolve(labelled);
      },
    },
  };
}

function readChoice(
  tx: ReadTx<GoogleScope> & { readonly action: ActionOrigin },
  input: LabelInput,
): Promise<AccountChoice> {
  return readAccountChoice(tx, {
    accountID: input.accountID,
    itemIDs: input.threadIDs,
    permission: 'gmail',
    isChange: true,
    onlyUses: tx.action.onlyUses,
  });
}

const OWN_NAMES: ReadonlySet<string> = new Set(['INBOX', 'UNREAD', 'STARRED', 'IMPORTANT']);

// Gmail takes the IDs of labels, and holds each name once in any case.
async function writeLabels(gmail: Gmail, intent: LabelIntent): Promise<Labelled> {
  const known = await gmail.readLabels();

  const ids = new Map(known.map((one) => [one.name.toLowerCase(), one.id]));

  const pickID = (name: string): string | undefined =>
    OWN_NAMES.has(name.toUpperCase()) ? name.toUpperCase() : ids.get(name.toLowerCase());

  const createdLabels: string[] = [];

  for (const name of intent.add) {
    if (pickID(name) === undefined) {
      const id = await gmail.createLabel(name);

      ids.set(name.toLowerCase(), id);
      createdLabels.push(name);
    }
  }

  const add = intent.add.flatMap((name) => pickID(name) ?? []);

  // A label that Gmail doesn't have is on no thread.
  const remove = intent.remove.flatMap((name) => pickID(name) ?? []);

  if (add.length + remove.length > 0) {
    for (const threadID of intent.threadGoogleIDs) {
      await gmail.writeThreadLabels(threadID, { add, remove });
    }
  }

  return { createdLabels };
}
