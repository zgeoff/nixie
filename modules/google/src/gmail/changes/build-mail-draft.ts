import { done, field, refuse } from '@heynixie/kernel';
import type { ActionOrigin, Operation, ProbeResult, ReadTx, WriteTx } from '@heynixie/kernel';
import { z } from 'zod';
import { ACCOUNT_SUBJECT_TYPE, GMAIL_ORIGIN } from '../../constants.ts';
import { accountIDInput } from '../../sends/account-id-input.ts';
import { makeSilences } from '../../sends/make-silences.ts';
import { toChangeError } from '../../sends/to-change-error.ts';
import { accountIDSchema } from '../../state/account-id-schema.ts';
import type { GoogleScope } from '../../types.ts';
import { createGmail } from '../../wire/gmail/create-gmail.ts';
import type { GmailDraft } from '../../wire/gmail/create-gmail.ts';
import {
  CHANGE_LIMIT_MS,
  CHANGE_TRIES,
  CHANGE_WAIT_MS,
  DRAFT_EFFECT,
  DRAFT_SUBJECT_TYPE,
  SETTLES_WITHIN_MS,
} from '../constants.ts';
import { describeGmailRefusal, gmailRefusal } from '../gmail-refusal.ts';
import type { GmailRefusal } from '../gmail-refusal.ts';
import { buildDraftFacts } from '../mail/build-draft-facts.ts';
import { writeSeenDraft } from '../mail/write-seen-draft.ts';
import { readHasGmail } from '../read-has-gmail.ts';
import { buildMailCard } from './build-mail-card.ts';
import { readShownMail } from './build-send-operation.ts';
import type { SendDeps } from './build-send-operation.ts';
import { MOST_PEOPLE, mailFields } from './mail-fields.ts';
import { outgoing } from './outgoing.ts';
import { readHeaderID } from './read-header-id.ts';
import { readFilesRefusal, readOutgoing } from './read-outgoing.ts';
import type { OutgoingAsk, OutgoingRead } from './read-outgoing.ts';
import { readRawMail } from './read-raw-mail.ts';

const draftInput = z
  .strictObject({
    ...mailFields.people,
    subject: mailFields.subject,
    ...mailFields.words,
    accountID: accountIDInput,
  })
  .refine((input) => [input.to, input.cc ?? [], input.bcc ?? []].flat().length <= MOST_PEOPLE, {
    error: 'name up to 20 addresses in to, cc and bcc together',
  });

type DraftInput = z.output<typeof draftInput>;

const draftOutput = z.object({
  accountID: field.id(ACCOUNT_SUBJECT_TYPE),

  // null for a draft that you said is there, which nixie can't look up.
  draftID: field.id(DRAFT_SUBJECT_TYPE).nullable(),
});

const draftIntent = outgoing.extend({ writtenAtMs: z.int() });

type DraftIntent = z.output<typeof draftIntent>;

interface WrittenDraft extends GmailDraft {
  readonly draftGoogleID: string;
}

type DraftDeps = Pick<SendDeps, 'callAccount' | 'files' | 'options'>;

// Writes a draft into Gmail, which reaches nobody.
export function buildMailDraft(
  deps: DraftDeps,
): Operation<
  GoogleScope,
  DraftInput,
  z.output<typeof draftOutput>,
  GmailRefusal,
  undefined,
  DraftIntent,
  WrittenDraft
> {
  const options = deps.options;
  const silences = makeSilences();

  const read = async (
    tx: ReadTx<GoogleScope> & { readonly action: ActionOrigin },
    input: DraftInput,
  ): Promise<OutgoingRead> => {
    const found = await readOutgoing(tx, toAsk(input), {
      isChange: true,
      onlyUses: tx.action.onlyUses,
    });

    if (found.kind === 'refused') {
      return found;
    }

    const refusal = await readFilesRefusal(tx, deps.files, found.mail.files);

    return refusal === null ? found : { kind: 'refused', refusal };
  };

  return {
    toolName: 'gmail_draft',
    description:
      "Writes a new mail into the drafts of {{ owner.name }}'s Gmail and sends nothing. Use it when {{ owner.name }} wants to look over or finish a mail in Gmail. The result holds the draft's ID, for gmail_read and gmail_send_draft.",
    input: draftInput,
    output: draftOutput,
    refusal: gmailRefusal,
    describeRefusal: (refusal) => describeGmailRefusal(refusal, options.ownerName),
    content: ['subject', 'text', 'html', 'files'],
    effects: [DRAFT_EFFECT],
    isOffered: readHasGmail,
    check: async (input, tx) => {
      const found = await read(tx, input);

      return found.kind === 'refused' ? refuse(found.refusal) : undefined;
    },
    impact: async (input, tx) => {
      const found = await read(tx, input);

      return {
        changesData: true,
        undoable: true,
        widensAccess: false,
        destinations: [],
        contacts: [GMAIL_ORIGIN],
        uses:
          found.kind === 'refused'
            ? []
            : [{ type: ACCOUNT_SUBJECT_TYPE, id: found.mail.accountID }],
        price: 0,
        effects: [DRAFT_EFFECT],
      };
    },
    describe: async (input, tx) => {
      const mail = await readShownMail(tx, toAsk(input));

      return mail === null
        ? { sentence: 'Write a draft that can no longer be written', fields: [] }
        : buildMailCard(mail, {
            verb: 'draft',
            approveLabel: 'Write',
            edits: ['subject', 'text'],
            draftFiles: [],
          });
    },
    apply: async (tx, input) => {
      const found = await read(tx, input);

      return found.kind === 'refused'
        ? refuse(found.refusal)
        : tx.send({ ...found.mail, writtenAtMs: tx.nowMs });
    },
    send: {
      intent: draftIntent,

      // A look that finds no draft has nixie write it again. At worst you have two.
      retry: { kind: 'never' },
      timeLimitMs: CHANGE_LIMIT_MS,
      settlesWithinMs: SETTLES_WITHIN_MS,
      waitMs: CHANGE_WAIT_MS,
      tries: () => CHANGE_TRIES,
      whenUnknown: 'ask',
      attempt: async (intent, context) => {
        const gmail = createGmail(deps.callAccount, context, intent.accountID);

        const headerID = await readHeaderID(context, intent.from);

        const raw = await readRawMail(
          { gmail, files: deps.files, context, ownerName: options.ownerName },
          { ...intent, headerID },
        );

        let draftGoogleID: string;

        try {
          draftGoogleID = await gmail.createDraft({ raw, threadID: intent.threadGoogleID });
        } catch (error) {
          const failure = toChangeError(error, intent.accountID, options.ownerName);

          silences.addFailure(context.key, failure);
          throw failure;
        }

        try {
          const draft = await gmail.readDraft(draftGoogleID);

          return { ...draft, draftGoogleID };
        } catch (error) {
          // The draft is there, so this is no refusal, and the look reads it.
          throw new Error('nixie wrote the draft and could not read it back', { cause: error });
        }
      },
      probe: async (intent, context): Promise<ProbeResult<WrittenDraft>> => {
        const gmail = createGmail(deps.callAccount, context, intent.accountID);

        const headerID = await readHeaderID(context, intent.from);
        const [draftGoogleID] = await gmail.readDraftIDs(`rfc822msgid:${headerID}`);

        if (draftGoogleID === undefined) {
          return { kind: silences.pickAnswer(context.key, context.attempt) };
        }

        const draft = await gmail.readDraft(draftGoogleID);

        return { kind: 'landed', sent: { ...draft, draftGoogleID } };
      },
      foundID: (sent) => sent.draftGoogleID,
      record: (tx, intent, outcome) =>
        outcome.kind === 'done'
          ? writeDraftDone(tx, intent.accountID, outcome.sent)
          : Promise.resolve(),
    },
  };
}

function toAsk(input: DraftInput): OutgoingAsk {
  return {
    kind: 'new',
    accountID: input.accountID,
    to: input.to,
    cc: input.cc ?? [],
    bcc: input.bcc ?? [],
    subject: input.subject,
    words: input,
  };
}

// Keeps the draft that Gmail holds now, and answers with its ID. A draft that nobody read back has none.
async function writeDraftDone(
  tx: WriteTx<GoogleScope>,
  accountID: string,
  written: WrittenDraft | null,
) {
  const draftID =
    written === null
      ? null
      : await writeSeenDraft(tx, {
          accountID,
          googleID: written.draftGoogleID,
          raw: written.raw,
          facts: buildDraftFacts(written),
        });

  return done({ accountID: accountIDSchema.parse(accountID), draftID });
}
