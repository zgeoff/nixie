import type { Files } from '@heynixie/files';
import { SendRefusedError, done, field, refuse } from '@heynixie/kernel';
import type { ActionOrigin, Operation, ProbeResult, ReadTx } from '@heynixie/kernel';
import type { OfferedTriggers } from '@heynixie/threads';
import { z } from 'zod';
import type { CallAccount } from '../../accounts/make-account-caller.ts';
import { readAccountChoice } from '../../accounts/read-account-choice.ts';
import { writeFailedCall } from '../../accounts/write-failed-call.ts';
import { ACCOUNT_SUBJECT_TYPE, GMAIL_ORIGIN } from '../../constants.ts';
import { buildItemDigest } from '../../items/build-item-digest.ts';
import { readSeen } from '../../items/read-seen.ts';
import { ONLY_ACCOUNT_WORDS } from '../../sends/constants.ts';
import { toChangeError } from '../../sends/to-change-error.ts';
import { accountIDSchema } from '../../state/account-id-schema.ts';
import type { GoogleOptions, GoogleScope } from '../../types.ts';
import { createGmail } from '../../wire/gmail/create-gmail.ts';
import type { SentRef } from '../../wire/gmail/create-gmail.ts';
import type { MAIL_OFFERS } from '../arrivals/mail-offers.ts';
import {
  CHANGE_LIMIT_MS,
  CHANGE_TRIES,
  CHANGE_WAIT_MS,
  MAIL_KINDS,
  MESSAGE_SUBJECT_TYPE,
  SEND_EFFECT,
  SEND_WITHIN_MS,
  SETTLES_WITHIN_MS,
  THREAD_SUBJECT_TYPE,
  WAIT_SUBJECT_TYPE,
} from '../constants.ts';
import { describeGmailRefusal, gmailRefusal } from '../gmail-refusal.ts';
import type { GmailRefusal } from '../gmail-refusal.ts';
import { draftFacts } from '../mail/draft-facts.ts';
import { mailFacts } from '../mail/mail-facts.ts';
import { writeSeenMail } from '../mail/write-seen-mail.ts';
import { readHasGmail } from '../read-has-gmail.ts';
import { parseReplyWake } from '../words/parse-reply-wake.ts';
import { buildMailCard } from './build-mail-card.ts';
import type { AnsweredMail, CardParts } from './build-mail-card.ts';
import { collectPeople } from './collect-people.ts';
import { outgoing } from './outgoing.ts';
import type { Outgoing } from './outgoing.ts';
import { readHeaderID } from './read-header-id.ts';
import { buildNewMail, readFilesRefusal, readOutgoing } from './read-outgoing.ts';
import type { OutgoingAsk, OutgoingRead } from './read-outgoing.ts';
import { readRawMail } from './read-raw-mail.ts';
import { readSentMail } from './read-sent-mail.ts';

export interface SendDeps {
  readonly options: Pick<
    GoogleOptions,
    'ownerName' | 'readZone' | 'replyExpiryMs' | 'wakeWindowMs'
  >;
  readonly callAccount: CallAccount;
  readonly files: Pick<Files, 'readBytes' | 'readInfo'>;
  readonly triggers: Pick<
    OfferedTriggers<typeof MAIL_OFFERS>,
    'limitWaitForAsker' | 'setWaitForAsker' | 'stopWaitForAsker'
  >;
}

interface SendShape<Input> {
  readonly toolName: string;
  readonly description: string;
  readonly input: z.ZodType<Input>;
  readonly content: readonly (keyof Input & string)[];
  readonly toAsk: (input: Input) => OutgoingAsk;

  // What the caller says of the wake for an answer, or null for a mail whose answer wakes nobody.
  readonly pickReplyWake: ((input: Input) => string | undefined) | null;
  readonly card: Pick<CardParts, 'edits' | 'verb'>;
}

const sendOutput = z.object({
  accountID: field.id(ACCOUNT_SUBJECT_TYPE),
  messageID: field.id(MESSAGE_SUBJECT_TYPE),

  // null for a mail that you said went, which nixie can't look up.
  threadID: field.id(THREAD_SUBJECT_TYPE).nullable(),

  // Both are null when no answer wakes anybody.
  replyTriggerID: field.id(WAIT_SUBJECT_TYPE).nullable(),
  replyWakesUntilMs: field.time().nullable(),
});

type SendOutput = z.output<typeof sendOutput>;

// Everything that an attempt needs, so each one writes the same mail.
const sendIntent = outgoing.extend({
  messageID: z.string(),
  writtenAtMs: z.int(),
  waitID: z.string().nullable(),
  replyWakeMs: z.int().nullable(),
});

type SendIntent = z.output<typeof sendIntent>;

interface Sent extends SentRef {
  readonly headerID: string;

  // When the attempt that sent it began.
  readonly startedAtMs: number;
}

// The three tools that send a mail, which differ in what they take it from. One rule covers them all.
export function buildSendOperation<Input>(
  deps: SendDeps,
  shape: SendShape<Input>,
): Operation<GoogleScope, Input, SendOutput, GmailRefusal, undefined, SendIntent, Sent> {
  const options = deps.options;

  const read = async (
    tx: ReadTx<GoogleScope> & { readonly action: ActionOrigin },
    input: Input,
  ): Promise<OutgoingRead> => {
    const found = await readOutgoing(tx, shape.toAsk(input), {
      isChange: true,
      onlyUses: tx.action.onlyUses,
    });

    if (found.kind === 'refused') {
      return found;
    }

    const refusal = await readFilesRefusal(tx, deps.files, found.mail.files);

    return refusal === null ? found : { kind: 'refused', refusal };
  };

  const readReplyWakeMs = (input: Input): number | null => {
    if (shape.pickReplyWake === null) {
      return null;
    }

    const asked = shape.pickReplyWake(input);

    if (asked === undefined) {
      return options.replyExpiryMs;
    }

    return asked === 'off' ? null : parseReplyWake(asked);
  };

  return {
    toolName: shape.toolName,
    description: shape.description,
    input: shape.input,
    output: sendOutput,
    refusal: gmailRefusal,
    describeRefusal: (refusal) => describeGmailRefusal(refusal, options.ownerName),
    content: shape.content,
    effects: [SEND_EFFECT],
    isOffered: readHasGmail,
    check: async (input, tx) => {
      const found = await read(tx, input);

      return found.kind === 'refused' ? refuse(found.refusal) : undefined;
    },
    impact: async (input, tx, intent) => {
      const found = intent === undefined ? await read(tx, input) : null;
      const mail = intent ?? (found?.kind === 'ready' ? found.mail : null);
      const people = mail === null ? [] : collectPeople(mail);

      return {
        changesData: true,
        undoable: false,
        widensAccess: false,
        destinations: people.map((id) => ({ kind: 'address', id })),
        contacts: [GMAIL_ORIGIN],
        uses: mail === null ? [] : [{ type: ACCOUNT_SUBJECT_TYPE, id: mail.accountID }],
        price: 0,
        effects: [SEND_EFFECT],
      };
    },
    describe: async (input, tx) => {
      const mail = await readShownMail(tx, shape.toAsk(input));

      if (mail === null) {
        return { sentence: 'Send a mail that can no longer go', fields: [] };
      }

      const saved = mail.draft === null ? null : await readSeen(tx, mail.draft.itemID);

      return buildMailCard(mail, {
        ...shape.card,
        approveLabel: 'Send',
        draftFiles: saved === null ? [] : draftFacts.parse(saved.facts).files,
        answered: await readAnswered(tx, mail, options.readZone),
        ...(shape.pickReplyWake === null
          ? {}
          : {
              replyWake: {
                lengthMs: readReplyWakeMs(input),
                isDefault: shape.pickReplyWake(input) === undefined,
              },
            }),
      });
    },
    apply: async (tx, input) => {
      const found = await read(tx, input);

      if (found.kind === 'refused') {
        return refuse(found.refusal);
      }

      const mail = found.mail;
      const subject = tx.newSubject(MESSAGE_SUBJECT_TYPE);

      // Before the mail goes, so the fastest answer finds whoever waits for it.
      await tx.append({
        kind: MAIL_KINDS.queued,
        subject,
        clear: { accountID: mail.accountID },
      });

      const replyWakeMs = readReplyWakeMs(input);

      const wait =
        replyWakeMs === null
          ? null
          : await deps.triggers.setWaitForAsker(tx.wired, tx.action, {
              key: subject.id,
              name: 'mail-arrived',
              match: { accountID: mail.accountID, answersID: subject.id },
              windowMs: options.wakeWindowMs,
            });

      const waitID = wait?.kind === 'set' ? wait.waitID : null;

      return tx.send({
        ...mail,
        messageID: subject.id,
        writtenAtMs: tx.nowMs,
        waitID,
        replyWakeMs: waitID === null ? null : replyWakeMs,
      });
    },
    send: {
      intent: sendIntent,

      // Gmail can't tell a repeat from a second mail.
      retry: { kind: 'never' },
      timeLimitMs: CHANGE_LIMIT_MS,
      settlesWithinMs: SETTLES_WITHIN_MS,
      waitMs: CHANGE_WAIT_MS,
      whenUnknown: 'ask',
      tries: () => CHANGE_TRIES,
      startBeforeMs: (_intent, times) => (times.approvedAtMs ?? times.queuedAtMs) + SEND_WITHIN_MS,
      attempt: async (intent, context) => {
        await context.read(async (tx) => {
          const choice = await readAccountChoice(tx, {
            accountID: intent.accountID,
            permission: 'gmail',
            isChange: true,
            onlyUses: context.action.onlyUses,
          });

          const refusal =
            choice.kind === 'refused'
              ? choice.refusal
              : await readFilesRefusal(
                  { wired: tx.wired, action: context.action },
                  deps.files,
                  intent.files,
                );

          if (refusal !== null) {
            throw new SendRefusedError(describeGmailRefusal(refusal, options.ownerName), {
              changed: 'nothing',
            });
          }
        });

        const allowed = context.destinations.map((place) => `${place.kind} ${place.id}`);
        const named = collectPeople(intent).map((address) => `address ${address}`);

        if (allowed.toSorted().join('\n') !== named.toSorted().join('\n')) {
          throw new SendRefusedError('It goes to other people than your rules allowed.', {
            changed: 'nothing',
          });
        }

        const gmail = createGmail(deps.callAccount, context, intent.accountID);

        const headerID = await readHeaderID(context, intent.from);

        const raw = await readRawMail(
          { gmail, files: deps.files, context, ownerName: options.ownerName },
          { ...intent, headerID },
        );

        try {
          const sent = await gmail.writeMail({ raw, threadID: intent.threadGoogleID });

          if (intent.draft !== null) {
            await removeSentDraft(gmail, intent.draft.googleID);
          }

          return {
            ...sent,
            headerID,
            startedAtMs: context.times.startedAtMs ?? intent.writtenAtMs,
          };
        } catch (error) {
          throw toChangeError(error, intent.accountID, options.ownerName);
        }
      },
      probe: async (intent, context): Promise<ProbeResult<Sent>> => {
        const gmail = createGmail(deps.callAccount, context, intent.accountID);

        const headerID = await readHeaderID(context, intent.from);

        const startedAtMs = context.times.startedAtMs ?? intent.writtenAtMs;

        const sent = await readSentMail(gmail, headerID, startedAtMs);

        // A mail that Gmail doesn't show may be on its way, so nothing here proves that it is missing.
        return sent === null
          ? { kind: 'unknown' }
          : { kind: 'landed', sent: { ...sent, headerID, startedAtMs } };
      },
      foundID: (sent) => sent.googleID,
      record: async (tx, intent, outcome) => {
        const subject = { type: MESSAGE_SUBJECT_TYPE, id: intent.messageID } as const;
        const isDone = outcome.kind === 'done';
        const sent = isDone ? outcome.sent : null;
        const mayHaveGone = isDone || outcome.mayHaveGone === true;

        // A mail that you said went is known only by the thread that it answered.
        const threadGoogleID = sent?.threadGoogleID ?? intent.threadGoogleID;

        const untilMs =
          intent.replyWakeMs === null || threadGoogleID === null || !mayHaveGone
            ? null
            : (sent?.startedAtMs ?? tx.nowMs) + intent.replyWakeMs;

        await (untilMs === null
          ? deps.triggers.stopWaitForAsker(tx.wired, subject.id)
          : deps.triggers.limitWaitForAsker(tx.wired, subject.id, untilMs));

        const gone =
          threadGoogleID === null || !mayHaveGone
            ? null
            : ({
                kind: MAIL_KINDS.sent,
                clear: {
                  threadDigest: buildItemDigest(tx, {
                    type: THREAD_SUBJECT_TYPE,
                    accountID: intent.accountID,
                    googleID: threadGoogleID,
                  }),
                },
                payload: { googleID: sent?.googleID ?? null, threadGoogleID },
              } as const);

        const isErased = (await tx.readSubjectState(subject)) === 'erased';

        if (gone !== null && isErased) {
          // An answer may have passed the poll before Gmail confirmed the send. Keep only the
          // thread for the account's next poll, and only while the sender still waits.
          const account = { type: ACCOUNT_SUBJECT_TYPE, id: intent.accountID } as const;

          if ((await tx.readSubjectState(account)) === 'present') {
            await tx.append({
              kind: MAIL_KINDS.sent,
              subject: account,
              clear: { ...gone.clear, messageID: subject.id },
              payload:
                untilMs !== null && untilMs > tx.nowMs
                  ? { threadGoogleID: gone.payload.threadGoogleID }
                  : {},
            });
          }
        } else if (gone !== null) {
          await tx.append({ ...gone, subject });
        }

        if (!isDone) {
          return writeFailedCall(tx, intent.accountID);
        }

        const seen =
          sent === null || isErased
            ? null
            : await writeSeenMail(tx, {
                accountID: intent.accountID,
                googleID: sent.googleID,
                messageID: intent.messageID,
                facts: {
                  threadGoogleID: sent.threadGoogleID,
                  headerID: sent.headerID,
                  references: [],
                  from: intent.from,
                  fromAddress: intent.from,
                  replyTo: [],
                  to: intent.to,
                  cc: intent.cc,
                  subject: intent.subject,
                  atMs: tx.nowMs,
                },
              });

        // A search can have given the mail an ID of its own before the look found it. A wait for an
        // answer may name that ID too.
        if (gone !== null && seen !== null && seen.messageID !== subject.id) {
          const found = { type: MESSAGE_SUBJECT_TYPE, id: seen.messageID } as const;

          await tx.append({
            kind: MAIL_KINDS.queued,
            subject: found,
            clear: { accountID: intent.accountID },
          });

          await tx.append({ ...gone, subject: found });
        }

        const waitID = untilMs === null ? null : intent.waitID;

        return done({
          accountID: accountIDSchema.parse(intent.accountID),
          messageID: seen?.messageID ?? sendOutput.shape.messageID.parse(intent.messageID),
          threadID: seen?.threadID ?? null,
          replyTriggerID: sendOutput.shape.replyTriggerID.parse(waitID),
          replyWakesUntilMs: untilMs,
        });
      },
    },
  };
}

// The mail that a card shows, or null for one that can't go any more. A card can't tell which accounts
// the work may use, so with several it says that the work has only one. Drawing it changes nothing, so a
// sign-in that ended meanwhile hides none of the mail that you decide on.
export async function readShownMail(
  tx: ReadTx<GoogleScope>,
  ask: OutgoingAsk,
): Promise<Outgoing | null> {
  const found = await readOutgoing(tx, ask, { isChange: false, onlyUses: [] });

  if (found.kind === 'ready') {
    return found.mail;
  }

  return ask.kind === 'new' && found.refusal.kind === 'choose-account'
    ? buildNewMail(ask, { accountID: '', from: ONLY_ACCOUNT_WORDS })
    : null;
}

// The mail that an answer answers, as its card names it, or null.
async function readAnswered(
  tx: ReadTx<GoogleScope>,
  mail: Pick<Outgoing, 'answered'>,
  readZone: GoogleOptions['readZone'],
): Promise<AnsweredMail | null> {
  const item = mail.answered === null ? null : await readSeen(tx, mail.answered.itemID);

  if (item === null) {
    return null;
  }

  const zone = await readZone(tx.wired);

  return { ...mailFacts.parse(item.facts), zone };
}

// The mail is out, so a draft that stays behind only needs tidying.
async function removeSentDraft(
  gmail: ReturnType<typeof createGmail>,
  googleID: string,
): Promise<void> {
  try {
    await gmail.removeDraft(googleID);
  } catch {
    // You see the draft in Gmail, beside the mail that went.
  }
}
