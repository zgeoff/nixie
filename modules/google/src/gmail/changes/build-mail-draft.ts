import { done, field, refuse } from '@heynixie/kernel';
import type { ActionOrigin, Operation, ProbeResult, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { writeFailedCall } from '../../accounts/write-failed-call.ts';
import { ACCOUNT_SUBJECT_TYPE, GMAIL_ORIGIN } from '../../constants.ts';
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
import { optionalAccountID } from '../reads/optional-account-id.ts';
import { buildMailCard } from './build-mail-card.ts';
import { readShownMail } from './build-send-operation.ts';
import type { SendDeps } from './build-send-operation.ts';
import { MOST_PEOPLE, mailFields } from './mail-fields.ts';
import { outgoing } from './outgoing.ts';
import { readFilesRefusal, readOutgoing } from './read-outgoing.ts';
import type { OutgoingAsk, OutgoingRead } from './read-outgoing.ts';
import { readRawMail } from './read-raw-mail.ts';
import { toChangeError } from './to-change-error.ts';

const draftInput = z
  .strictObject({
    to: mailFields.people.to.exactOptional(),
    cc: mailFields.people.cc,
    bcc: mailFields.people.bcc,
    subject: mailFields.subject.exactOptional(),
    messageID: mailFields.answered.messageID.exactOptional(),
    replyAll: mailFields.answered.replyAll,
    ...mailFields.words,
    accountID: optionalAccountID,
  })
  .refine(
    (input) =>
      input.messageID === undefined
        ? input.to !== undefined && input.subject !== undefined && input.replyAll === undefined
        : [input.to, input.cc, input.bcc, input.subject].every((given) => given === undefined),
    {
      error:
        'give to and subject for a new mail, or messageID for an answer, whose people and subject come from the mail',
    },
  )
  .refine(
    (input) => [input.to ?? [], input.cc ?? [], input.bcc ?? []].flat().length <= MOST_PEOPLE,
    { error: 'name up to 20 addresses in to, cc and bcc together' },
  );

type DraftInput = z.output<typeof draftInput>;

const draftOutput = z.object({
  accountID: field.id(ACCOUNT_SUBJECT_TYPE),

  // null for a draft that you said is there, which nixie can't look up.
  draftID: field.id(DRAFT_SUBJECT_TYPE).nullable(),
});

const draftIntent = outgoing.extend({ headerID: z.string(), writtenAtMs: z.int() });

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

  const read = async (
    tx: ReadTx<GoogleScope> & { readonly action: ActionOrigin },
    input: DraftInput,
  ): Promise<OutgoingRead> => {
    const found = await readOutgoing(tx, toAsk(input), tx.action.onlyUses);

    if (found.kind === 'refused') {
      return found;
    }

    const refusal = await readFilesRefusal(tx, deps.files, found.mail.files);

    return refusal === null ? found : { kind: 'refused', refusal };
  };

  return {
    toolName: 'gmail_draft',
    description:
      "Writes a draft into {{ owner.name }}'s Gmail and sends nothing. Use it when {{ owner.name }} wants to look over or finish a mail in Gmail. Give to and subject for a new mail, or messageID to answer one. The result holds the draft's ID, for gmail_read and gmail_send_draft.",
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
            edits: input.messageID === undefined ? ['subject', 'text'] : ['text'],
            draftFiles: [],
          });
    },
    apply: async (tx, input) => {
      const found = await read(tx, input);

      if (found.kind === 'refused') {
        return refuse(found.refusal);
      }

      const mail = found.mail;
      const made = tx.newSubject(DRAFT_SUBJECT_TYPE);

      return tx.send({
        ...mail,

        // Every attempt writes the same one, so a look finds the draft.
        headerID: `${made.id}${mail.from.slice(mail.from.lastIndexOf('@'))}`,
        writtenAtMs: tx.nowMs,
      });
    },
    send: {
      intent: draftIntent,

      // A look that finds no draft has nixie write it again. At worst you have two.
      retry: { kind: 'never' },
      timeLimitMs: CHANGE_LIMIT_MS,
      settlesWithinMs: SETTLES_WITHIN_MS,
      waitMs: CHANGE_WAIT_MS,
      tries: () => CHANGE_TRIES,
      whenUnknown: 'fail',
      attempt: async (intent, context) => {
        const gmail = createGmail(deps.callAccount, context, intent.accountID);

        const raw = await readRawMail(
          { gmail, files: deps.files, context, ownerName: options.ownerName },
          intent,
        );

        let draftGoogleID: string;

        try {
          draftGoogleID = await gmail.createDraft({ raw, threadID: intent.threadGoogleID });
        } catch (error) {
          throw toChangeError(error, intent.accountID, options.ownerName);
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

        const ids = await gmail.readDraftIDs(`rfc822msgid:${intent.headerID}`);

        const [draftGoogleID] = ids;

        if (draftGoogleID === undefined) {
          return { kind: 'missing' };
        }

        const draft = await gmail.readDraft(draftGoogleID);

        return { kind: 'landed', sent: { ...draft, draftGoogleID } };
      },
      foundID: (sent) => sent.draftGoogleID,
      record: async (tx, intent, outcome) => {
        if (outcome.kind !== 'done') {
          await writeFailedCall(tx, intent.accountID);

          return;
        }

        const written = outcome.sent;

        const draftID =
          written === null
            ? null
            : await writeSeenDraft(
                tx,
                {
                  accountID: intent.accountID,
                  googleID: written.draftGoogleID,
                  raw: written.raw,
                  facts: buildDraftFacts(written),
                },
                options.keepSeenMs,
              );

        return done({ accountID: accountIDSchema.parse(intent.accountID), draftID });
      },
    },
  };
}

function toAsk(input: DraftInput): OutgoingAsk {
  return input.messageID === undefined
    ? {
        kind: 'new',
        accountID: input.accountID,
        to: input.to ?? [],
        cc: input.cc ?? [],
        bcc: input.bcc ?? [],
        subject: input.subject ?? '',
        words: input,
      }
    : {
        kind: 'answer',
        messageID: input.messageID,
        isReplyAll: input.replyAll ?? false,
        words: input,
      };
}
