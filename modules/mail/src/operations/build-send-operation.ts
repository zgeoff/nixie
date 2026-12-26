import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import type { Files } from '@heynixie/files';
import { PlaceRefusedError, SendRefusedError, done, field } from '@heynixie/kernel';
import type { AttemptContext, Description, Operation, ProbeResult, ReadTx } from '@heynixie/kernel';
import { buildOutgoingMail } from '@heynixie/mail-text';
import type { OfferedTriggers } from '@heynixie/threads';
import { z } from 'zod';
import type { MAIL_OFFERS } from '../arrivals/mail-offers.ts';
import { toKeptOrigin } from '../arrivals/to-kept-origin.ts';
import {
  MAILBOX_SUBJECT_TYPE,
  MAIL_KINDS,
  MAIL_SUBJECT_TYPE,
  SEND_EFFECT,
  THREAD_SUBJECT_TYPE,
  WAIT_SUBJECT_TYPE,
} from '../constants.ts';
import type { QueuedPayload } from '../state/parse-mail-event.ts';
import {
  readHasMailbox,
  readHasSwitchedSince,
  readMailbox,
  readMailboxToSendFrom,
} from '../state/read-mailbox.ts';
import { readMail } from '../state/read-mails.ts';
import { toMailID } from '../state/to-mail-id.ts';
import { toMessageDigest } from '../state/to-message-digest.ts';
import { toThreadID } from '../state/to-thread-id.ts';
import { writeMailThread } from '../state/write-mail-thread.ts';
import type {
  ConnectedMailbox,
  MailOptions,
  MailScope,
  MailTokens,
  Outside,
  SentMail,
} from '../types.ts';
import { formatLength } from './format-length.ts';
import { parseReplyWake } from './parse-reply-wake.ts';
import { describeMailRefusal, mailRefusal, refuseMail } from './refuse-mail.ts';
import type { MailRefusal } from './refuse-mail.ts';
import { watchRequests } from './watch-requests.ts';

export interface SendDeps {
  readonly options: MailOptions;
  readonly tokens: Pick<MailTokens, 'seal'>;
  readonly files: Pick<Files, 'readInfo' | 'readBytes'>;
  readonly triggers: Pick<
    OfferedTriggers<typeof MAIL_OFFERS>,
    'setWaitForAsker' | 'limitWaitForAsker' | 'stopWaitForAsker'
  >;
}

// What a mail takes from its input, or from the mail that it answers.
interface Draft {
  readonly to: readonly string[];
  readonly subject: string;
  readonly references: readonly string[];

  // null for a mail that starts a thread.
  readonly threadID: string | null;

  // The mail that it answers, or null.
  readonly answersID: string | null;
}

interface SharedInput {
  readonly text: string;
  readonly files?: readonly string[];
  readonly replyWake?: string;
}

interface SendShape<Input extends SharedInput> {
  readonly description: string;
  readonly input: z.ZodType<Input>;
  readonly content: readonly (keyof Input & string)[];
  readonly readDraft: (tx: ReadTx<MailScope>, input: Input) => Promise<Draft | MailRefusal['kind']>;

  // Where a card edits the subject, or null when it can't.
  readonly subjectEdit: readonly string[] | null;
}

const sendOutput = z.object({
  mailID: field.id(MAIL_SUBJECT_TYPE),
  threadID: field.id(THREAD_SUBJECT_TYPE),

  // Both are null when no answer wakes anybody.
  replyTriggerID: field.id(WAIT_SUBJECT_TYPE).nullable(),
  replyWakesUntilMs: field.time().nullable(),
});

type SendOutput = z.output<typeof sendOutput>;

// Everything that an attempt needs, so each one builds the same mail.
const sendIntent = z.object({
  mailID: z.string(),

  // A mail never leaves from another mailbox than the one it was written for.
  mailboxID: z.string(),
  threadID: z.string(),
  messageID: z.string(),
  answersID: z.string().nullable(),
  to: z.array(z.string()),
  subject: z.string(),
  text: z.string(),
  files: z.array(z.string()),
  references: z.array(z.string()),
  writtenAtMs: z.int(),
  waitID: z.string().nullable(),
  replyWakeMs: z.int().nullable(),
});

type SendIntent = z.output<typeof sendIntent>;

const MOST_FILE_BYTES = 25 * 1024 * 1024;

// A request that hears nothing for this long is given up on. The largest mail needs most of it.
const ATTEMPT_LIMIT_MS = 60_000;

// The service shows a mail that it took at once. A look that comes too soon asks you, and never sends the
// mail again.
const SETTLES_WITHIN_MS = 10_000;

// The caller hears of a mail that takes longer once it ends.
const WAIT_MS = 10_000;

// How long after your yes, or after the request when no card was needed, a mail may still go.
const SEND_WITHIN_MS = 24 * 60 * 60_000;

// A mail that the service took, with when the attempt that sent it began.
interface LandedMail extends SentMail {
  readonly startedAtMs: number | null;
}

// mail.send and mail.reply, which differ in what they read a mail from and have the same effect.
export function buildSendOperation<Input extends SharedInput>(
  deps: SendDeps,
  shape: SendShape<Input>,
): Operation<MailScope, Input, SendOutput, MailRefusal, undefined, SendIntent, LandedMail> {
  const options = deps.options;
  const host = options.host;

  const readRefusal = async (
    tx: Parameters<Files['readInfo']>[0] & ReadTx<MailScope>,
    input: Input,
  ): Promise<MailRefusal['kind'] | null> => {
    const hasMailbox = await readHasMailbox(tx);

    if (!hasMailbox) {
      return 'no-mailbox';
    }

    const draft = await shape.readDraft(tx, input);

    if (typeof draft === 'string') {
      return draft;
    }

    let bytes = 0;

    for (const fileID of input.files ?? []) {
      const file = await deps.files.readInfo(tx, fileID);

      if (file === null || 'kind' in file) {
        return 'no-file';
      }

      bytes += file.bytes;
    }

    return bytes > MOST_FILE_BYTES ? 'too-many-bytes' : null;
  };

  const readReplyWakeMs = (input: SharedInput): number | null => {
    if (input.replyWake === 'off') {
      return null;
    }

    return input.replyWake === undefined
      ? options.settings.replyExpiryMs
      : parseReplyWake(input.replyWake);
  };

  return {
    description: shape.description,
    input: shape.input,
    output: sendOutput,
    refusal: mailRefusal,
    describeRefusal: describeMailRefusal,
    content: shape.content,
    effects: [SEND_EFFECT],
    isOffered: readHasMailbox,
    check: async (input, tx) => {
      const refusal = await readRefusal(tx, input);

      return refusal === null ? undefined : refuseMail(refusal);
    },
    impact: async (input, tx) => {
      const mailbox = await readMailboxToSendFrom(tx);
      const draft = await shape.readDraft(tx, input);

      return {
        changesData: true,
        undoable: false,
        widensAccess: false,
        destinations:
          typeof draft === 'string' ? [] : draft.to.map((id) => ({ kind: 'address', id })),
        contacts: [...host.origins, ...(mailbox?.foundOrigins ?? [])],
        uses: mailbox === null ? [] : [{ type: MAILBOX_SUBJECT_TYPE, id: mailbox.mailboxID }],
        price: 0,

        // For a reply too, so one rule covers both.
        effects: [SEND_EFFECT],
      };
    },
    describe: async (input, tx) => {
      const draft = await shape.readDraft(tx, input);

      const shown = typeof draft === 'string' ? null : draft;

      return buildCard(shown, input, {
        replyWakeMs: readReplyWakeMs(input),
        subjectEdit: shape.subjectEdit,
      });
    },
    apply: async (tx, input) => {
      const refusal = await readRefusal(tx, input);
      const mailbox = await readMailbox(tx);
      const draft = await shape.readDraft(tx, input);

      if (refusal !== null || mailbox === null || typeof draft === 'string') {
        return refuseMail(refusal ?? 'no-mailbox');
      }

      const mail = tx.newSubject(MAIL_SUBJECT_TYPE);

      const threadID = await writeMailThread(tx, draft.threadID);

      // The mail's own ID makes it, so every attempt sends the same one.
      const messageID = `${mail.id}${mailbox.address.slice(mailbox.address.lastIndexOf('@'))}`;
      const attachments: QueuedPayload['attachments'] = [];

      for (const fileID of input.files ?? []) {
        const file = await deps.files.readInfo(tx, fileID);

        if (file !== null && !('kind' in file)) {
          attachments.push({
            name: file.name,
            mediaType: file.mediaType,
            bytes: file.bytes,
            fileID,
          });
        }
      }

      // Before the mail goes, so that the fastest answer finds its thread and its wait.
      await tx.append({
        kind: MAIL_KINDS.queued,
        subject: mail,
        copies: [],
        clear: {
          threadID,
          mailboxID: mailbox.mailboxID,
          messageDigest: toMessageDigest(tx, messageID),
          atMs: tx.nowMs,
        },
        payload: {
          from: mailbox.address,
          to: [...draft.to],
          subject: draft.subject,
          text: input.text,
          attachments,
          messageID,
          references: [...draft.references],
        } satisfies QueuedPayload,
      });

      const replyWakeMs = readReplyWakeMs(input);

      const wait =
        replyWakeMs === null
          ? null
          : await deps.triggers.setWaitForAsker(tx.wired, tx.action, {
              key: mail.id,
              name: 'arrived',
              match: { threadID },
              copies: [mail],

              // A window can't outlast its wait.
              windowMs: Math.min(options.settings.wakeWindowMs, replyWakeMs),
            });

      const waitID = wait?.kind === 'set' ? wait.waitID : null;

      return tx.send({
        mailID: mail.id,
        mailboxID: mailbox.mailboxID,
        threadID,
        messageID,
        answersID: draft.answersID,
        to: [...draft.to],
        subject: draft.subject,
        text: input.text,
        files: [...(input.files ?? [])],
        references: [...draft.references],
        writtenAtMs: tx.nowMs,
        waitID,
        replyWakeMs: waitID === null ? null : replyWakeMs,
      });
    },
    send: {
      intent: sendIntent,

      // The service can't tell a repeat from a second mail.
      retry: { kind: 'never' },
      timeLimitMs: ATTEMPT_LIMIT_MS,
      settlesWithinMs: SETTLES_WITHIN_MS,
      waitMs: WAIT_MS,
      startBeforeMs: (_intent, times) => (times.approvedAtMs ?? times.queuedAtMs) + SEND_WITHIN_MS,
      attempt: async (intent, context) => {
        const mailbox = await context.read((tx) => readSendingMailbox(tx, intent, context.attempt));
        const raw = await readRawMail(deps, intent, { context, address: mailbox.address });

        const requests = watchRequests(context.network);
        const out = toOutside(deps, mailbox, { network: requests.network, signal: context.signal });

        try {
          const sent = await host.send(out, {
            raw,
            messageID: intent.messageID,
            isRepeat: context.attempt > 1,
          });

          return { hostID: sent.hostID, startedAtMs: context.times.startedAtMs };
        } catch (error) {
          throw requests.hasLeft() ? error : toRegionalWait(error, host.hostSuffixes);
        }
      },
      probe: async (intent, context): Promise<ProbeResult<LandedMail>> => {
        const mailbox = await context.read((tx) => readMailbox(tx));

        if (mailbox?.mailboxID !== intent.mailboxID) {
          return { kind: 'unknown' };
        }

        const sent = await host.readSent(toOutside(deps, mailbox, context), intent.messageID);

        // A mail that the service doesn't show may be on its way, so nothing here proves that it is
        // missing.
        return sent === null
          ? { kind: 'unknown' }
          : {
              kind: 'landed',
              sent: { hostID: sent.hostID, startedAtMs: context.times.startedAtMs },
            };
      },
      foundID: (sent) => sent.hostID,
      record: async (tx, intent, outcome) => {
        const subject = { type: MAIL_SUBJECT_TYPE, id: intent.mailID } as const;
        const isDone = outcome.kind === 'done';
        const mayHaveGone = isDone || outcome.mayHaveGone === true;

        // Without the service's word on the mail, nothing here says when its attempt began.
        const fromMs = isDone ? (outcome.sent?.startedAtMs ?? tx.nowMs) : tx.nowMs;
        const untilMs = intent.replyWakeMs === null ? null : fromMs + intent.replyWakeMs;

        // Nobody answers a mail that never went.
        await (untilMs !== null && mayHaveGone
          ? deps.triggers.limitWaitForAsker(tx.wired, intent.mailID, untilMs)
          : deps.triggers.stopWaitForAsker(tx.wired, intent.mailID));

        await (isDone
          ? tx.append({
              kind: MAIL_KINDS.sent,
              subject,

              // null for a mail that you said went, which nobody could look up.
              clear: { hostID: outcome.sent?.hostID ?? null },
            })
          : tx.append({ kind: MAIL_KINDS.failed, subject, clear: { mayHaveGone } }));

        return isDone
          ? done({
              mailID: toMailID(intent.mailID),
              threadID: toThreadID(intent.threadID),
              replyTriggerID: sendOutput.shape.replyTriggerID.parse(intent.waitID),
              replyWakesUntilMs: untilMs,
            })
          : undefined;
      },
    },
  };
}

interface CardParts {
  readonly replyWakeMs: number | null;
  readonly subjectEdit: readonly string[] | null;
}

function buildCard(draft: Draft | null, input: SharedInput, parts: CardParts): Description {
  const [first, ...others] = draft?.to ?? [];
  const length = parts.replyWakeMs === null ? null : formatLength(parts.replyWakeMs);
  const more = others.length === 0 ? '' : ` and ${String(others.length)} more`;

  return {
    sentence: first === undefined ? 'Answer a mail that is gone' : `Send a mail to ${first}${more}`,
    fields: [
      { label: 'To', value: draft?.to.join(', ') ?? '' },
      {
        label: 'Subject',
        value: draft?.subject ?? '',
        ...(parts.subjectEdit === null
          ? {}
          : { edit: { kind: 'text', path: parts.subjectEdit } as const }),
      },
      { label: 'Text', value: input.text, edit: { kind: 'text', path: ['text'] } },
      ...(input.files ?? []).map((id) => ({
        label: 'File',
        file: { type: FILE_SUBJECT_TYPE, id },
      })),
      {
        label: 'An answer wakes the assistant',
        value:
          length === null
            ? 'never'
            : `for ${length}${input.replyWake === undefined ? ', the default' : ''}`,
      },
    ],
    approveLabel: 'Send',
  };
}

async function readSendingMailbox(
  tx: ReadTx<MailScope>,
  intent: SendIntent,
  attempt: number,
): Promise<ConnectedMailbox> {
  const mailbox = await readMailbox(tx);

  if (mailbox?.mailboxID !== intent.mailboxID) {
    throw new SendRefusedError('the mailbox that it was to go from is no longer connected', {
      changed: 'nothing',
    });
  }

  // Connecting another mailbox ends what waited on this one, also once this one is back. A later attempt
  // can be your own "Send it again", which goes from here.
  if (attempt === 1) {
    const hasSwitched = await readHasSwitchedSince(tx, intent.mailboxID, intent.writtenAtMs);

    if (hasSwitched) {
      throw new SendRefusedError('another mailbox was connected since it was written', {
        changed: 'nothing',
      });
    }
  }

  const answered = intent.answersID === null ? undefined : await readMail(tx, intent.answersID);

  if (answered === null) {
    throw new SendRefusedError('the mail that it answers was forgotten', { changed: 'nothing' });
  }

  return mailbox;
}

interface RawParts {
  readonly context: AttemptContext<MailScope>;
  readonly address: string;
}

// The mail as it goes out. It goes to whom the rules allowed, and to nobody else.
async function readRawMail(
  deps: Pick<SendDeps, 'files'>,
  intent: SendIntent,
  parts: RawParts,
): Promise<Uint8Array> {
  const allowed = parts.context.destinations.map((place) => `${place.kind} ${place.id}`);
  const named = intent.to.map((address) => `address ${address}`);

  if (allowed.toSorted().join('\n') !== named.toSorted().join('\n')) {
    throw new SendRefusedError('it goes to other people than your rules allowed', {
      changed: 'nothing',
    });
  }

  const files: { name: string; mediaType: string; bytes: Uint8Array }[] = [];

  for (const fileID of intent.files) {
    const read = await deps.files.readBytes(parts.context, fileID);

    if (read.kind !== 'read') {
      throw new SendRefusedError('one of its files is gone', { changed: 'nothing' });
    }

    files.push({ name: read.file.name, mediaType: read.file.mediaType, bytes: read.bytes });
  }

  const raw = buildOutgoingMail({
    messageID: intent.messageID,
    from: parts.address,
    to: intent.to,
    subject: intent.subject,
    text: intent.text,
    references: intent.references,
    files,
    sentAtMs: intent.writtenAtMs,
  });

  if (raw === null) {
    throw new SendRefusedError('an address or an ID in it can go in no mail', {
      changed: 'nothing',
    });
  }

  return raw;
}

function toOutside(
  deps: Pick<SendDeps, 'tokens'>,
  mailbox: ConnectedMailbox,
  context: Pick<Outside, 'network' | 'signal'>,
): Outside {
  return {
    network: context.network,
    signal: context.signal,
    secret: deps.tokens.seal(mailbox.secretRef),
    address: mailbox.address,
  };
}

// A regional host that the service named goes in the next attempt's contacts, once the poll has saved it, so
// the mail tries again. Every other failure stays as it is.
function toRegionalWait(failure: unknown, hostSuffixes: readonly string[]): unknown {
  return failure instanceof PlaceRefusedError && toKeptOrigin(failure.place, hostSuffixes) !== null
    ? new SendRefusedError(failure.message, { changed: 'nothing', canClear: true })
    : failure;
}
