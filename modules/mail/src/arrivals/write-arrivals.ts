import type { Files, StagedFile } from '@heynixie/files';
import type { ReadTx, WorkerContext, WriteTx } from '@heynixie/kernel';
import { parseMail } from '@heynixie/mail-text';
import type { ParsedMail } from '@heynixie/mail-text';
import type { OfferedTriggers } from '@heynixie/threads';
import {
  MAILBOX_KINDS,
  MAILBOX_SUBJECT_TYPE,
  MAIL_KINDS,
  MAIL_SUBJECT_TYPE,
  MOST_LISTED,
} from '../constants.ts';
import type { ReceivedPayload } from '../state/parse-mail-event.ts';
import { readAnsweredThread } from '../state/read-answered-thread.ts';
import { readMailbox } from '../state/read-mailbox.ts';
import { toMessageDigest } from '../state/to-message-digest.ts';
import { toThreadID } from '../state/to-thread-id.ts';
import { writeMailThread } from '../state/write-mail-thread.ts';
import type { ConnectedMailbox, HostChanges, HostMail, MailOptions, MailScope } from '../types.ts';
import { buildUnreadableMail } from './build-unreadable-mail.ts';
import { isMailMatch } from './is-mail-match.ts';
import type { MAIL_OFFERS } from './mail-offers.ts';
import { readIsYours } from './read-is-yours.ts';

export type StageFile = Pick<Files, 'stage' | 'save'>;

export interface ArrivalParts {
  // The mailbox as it was when the poll began.
  readonly mailbox: ConnectedMailbox;
  readonly options: Pick<MailOptions, 'isYours'>;
  readonly fire: OfferedTriggers<typeof MAIL_OFFERS>['fire'];
  readonly files: StageFile;
}

interface StagedMail {
  readonly mail: Pick<HostMail, 'hostID' | 'receivedAtMs'>;
  readonly parsed: ParsedMail;

  // The attachments that the mail lists, with null for each that nixie doesn't keep.
  readonly attachments: readonly (StagedFile | null)[];
}

// Writes what a poll read, with its new place. It writes nothing when nothing changed.
export async function writeArrivals(
  context: Pick<WorkerContext<MailScope>, 'read' | 'write' | 'log'>,
  changes: HostChanges,
  parts: ArrivalParts,
): Promise<void> {
  const fresh = await context.read((tx) => readNewMails(tx, changes.mails, parts.mailbox));

  const isMoved = JSON.stringify(changes.cursor) !== JSON.stringify(parts.mailbox.cursor);

  if (fresh.length === 0 && !isMoved) {
    return;
  }

  const staged: StagedMail[] = [];

  for (const mail of fresh) {
    const one = await stageMail(context, mail, parts.files);

    staged.push(one);
  }

  await context.write(async (tx) => {
    const mailbox = await readMailbox(tx);

    // You disconnected it while the poll was out.
    if (mailbox?.mailboxID !== parts.mailbox.mailboxID) {
      return;
    }

    for (const mail of staged) {
      await writeArrival(tx, mail, parts);
    }

    await tx.append({
      kind: MAILBOX_KINDS.cursorMoved,
      subject: { type: MAILBOX_SUBJECT_TYPE, id: mailbox.mailboxID },
      clear: { cursor: changes.cursor },
    });
  });
}

// The mails that nixie hasn't taken in, each once. A service that lost the poll's place lists the whole
// inbox again, with the mail from before the mailbox was connected.
async function readNewMails(
  tx: Pick<ReadTx<MailScope>, 'db'>,
  listed: readonly HostMail[],
  mailbox: ConnectedMailbox,
): Promise<readonly HostMail[]> {
  if (listed.length === 0) {
    return [];
  }

  const rows = await tx.db
    .selectFrom('mail_mails')
    .select('host_id')
    .where('mailbox_id', '=', mailbox.mailboxID)
    .where('state', '=', 'received')
    .where(
      'host_id',
      'in',
      listed.map((mail) => mail.hostID),
    )
    .execute();

  const known = new Set(rows.map((row) => row.host_id));

  const fresh = new Map(
    listed
      .filter((mail) => mail.receivedAtMs >= mailbox.startsAtMs && !known.has(mail.hostID))
      .map((mail) => [mail.hostID, mail]),
  );

  return [...fresh.values()];
}

// The most bytes of attachments that nixie keeps of one mail.
const KEPT_ATTACHMENT_BYTES = 25 * 1024 * 1024;

async function stageMail(
  context: Pick<WorkerContext<MailScope>, 'log'>,
  mail: HostMail,
  files: StageFile,
): Promise<StagedMail> {
  const parsed = parseArrival(context, mail);
  const attachments: (StagedFile | null)[] = [];
  let bytes = 0;

  for (const attachment of parsed.attachments) {
    bytes += attachment.content.byteLength;

    const file =
      bytes > KEPT_ATTACHMENT_BYTES
        ? null
        : await files.stage({
            name: attachment.name,
            mediaType: attachment.mediaType,
            bytes: attachment.content,
          });

    attachments.push(file);
  }

  return { mail, parsed, attachments };
}

// A stranger writes the mail, so one that can't be read is kept in short, and the poll goes on past it.
// The error can quote the mail, so the log leaves it out.
function parseArrival(context: Pick<WorkerContext<MailScope>, 'log'>, mail: HostMail): ParsedMail {
  try {
    return parseMail(mail.raw);
  } catch {
    context.log('mail.unreadable', { hostID: mail.hostID }, 'error');

    return buildUnreadableMail(mail.raw);
  }
}

// A service's clock can count whole seconds, so a mail can have come this long after its time.
const CLOCK_STEP_MS = 999;

async function writeArrival(
  tx: WriteTx<MailScope>,
  staged: StagedMail,
  parts: ArrivalParts,
): Promise<void> {
  const mail = staged.mail;
  const parsed = staged.parsed;
  const subject = tx.newSubject(MAIL_SUBJECT_TYPE);
  const mailboxID = parts.mailbox.mailboxID;

  const answered = await readAnsweredThread(tx, parsed.references);
  const threadID = await writeMailThread(tx, answered);

  const attachments: ReceivedPayload['attachments'] = [];

  for (const [index, attachment] of parsed.attachments.entries()) {
    const file = staged.attachments[index] ?? null;

    // A working part of the mail, which goes with it.
    const saved =
      file === null
        ? null
        : await parts.files.save(tx.wired, file, { copies: [subject], isListed: false });

    attachments.push({
      name: attachment.name,
      mediaType: attachment.mediaType,
      bytes: attachment.content.byteLength,
      fileID: saved?.id ?? null,
    });
  }

  await tx.append({
    kind: MAIL_KINDS.received,
    subject,
    copies: [],
    clear: {
      threadID,
      mailboxID,
      hostID: mail.hostID,
      messageDigest: parsed.messageID === null ? null : toMessageDigest(tx, parsed.messageID),
      atMs: mail.receivedAtMs,
    },
    payload: {
      from: parsed.from,
      to: parsed.to.slice(0, MOST_LISTED),
      toTotal: parsed.to.length,
      cc: parsed.cc.slice(0, MOST_LISTED),
      ccTotal: parsed.cc.length,
      subject: parsed.subject,
      text: parsed.text,
      html: parsed.html,
      isCut: parsed.isCut,
      attachments,
      attachmentsTotal: parsed.attachments.length,
      messageID: parsed.messageID,
      references: [...parsed.references],
    } satisfies ReceivedPayload,
  });

  const isYours = await readIsYours(tx, parsed.from, parts.options);

  const matched = { from: parsed.from, subject: parsed.subject, threadID };

  await parts.fire(tx.wired, 'arrived', {
    fromMs: mail.receivedAtMs,
    atMs: mail.receivedAtMs + CLOCK_STEP_MS,
    uses: [{ type: MAILBOX_SUBJECT_TYPE, id: mailboxID }],
    isMatch: (match) => isMailMatch(match, matched, isYours),
    message: {
      key: subject.id,
      value: {
        mailID: subject.id,
        threadID: toThreadID(threadID),
        from: parsed.from,
        subject: parsed.subject,
      },
      copies: [subject],
    },
  });
}
