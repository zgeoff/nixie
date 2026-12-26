import type { ActionID, ReadTx } from '@heynixie/kernel';
import { toTagged } from '@zgeoff/std';
import { z } from 'zod';
import { MAILBOX_SUBJECT_TYPE } from '../constants.ts';
import type { ConnectedMailbox, MailScope } from '../types.ts';
import { parseMailEvent } from './parse-mail-event.ts';

const origins = z.array(z.string());

type MailboxTx = Pick<ReadTx<MailScope>, 'db' | 'readPayload'>;

// The connected mailbox, or null for none. A damaged record throws, so nothing goes out from an address
// that nixie can't read.
export async function readMailbox(tx: MailboxTx): Promise<ConnectedMailbox | null> {
  const row = await tx.db
    .selectFrom('mail_mailboxes')
    .selectAll()
    .where('is_connected', '=', 1)
    .executeTakeFirst();

  if (row === undefined) {
    return null;
  }

  return {
    mailboxID: row.mailbox_id,
    address: await readAddress(tx, row.event_id),
    secretRef: row.secret_ref,
    connectedBy: toTagged<ActionID>(row.connected_by),
    sinceSeq: row.since_seq,
    startsAtMs: row.starts_at_ms,
    connectedAtMs: row.connected_at_ms,
    cursor: row.cursor === null ? null : z.json().parse(JSON.parse(row.cursor)),
    foundOrigins: origins.parse(JSON.parse(row.found_origins)),
  };
}

type SendingMailbox = Pick<ConnectedMailbox, 'mailboxID' | 'foundOrigins'>;

// The mailbox that a mail goes from: the connected one, or else the one that you disconnected last, so
// its hold keeps the mail waiting. Null before you connect any.
export async function readMailboxToSendFrom(
  tx: MailboxTx & Pick<ReadTx<MailScope>, 'readHolds'>,
): Promise<SendingMailbox | null> {
  const connected = await readMailbox(tx);

  if (connected !== null) {
    return connected;
  }

  const holds = await tx.readHolds();

  // Connecting any mailbox releases every such hold, so at most one stands.
  const held = holds.find(
    (hold) => hold.subject.type === MAILBOX_SUBJECT_TYPE && hold.reason.kind === 'feature',
  );

  const row =
    held === undefined
      ? undefined
      : await tx.db
          .selectFrom('mail_mailboxes')
          .select(['mailbox_id', 'found_origins'])
          .where('mailbox_id', '=', held.subject.id)
          .executeTakeFirst();

  return row === undefined
    ? null
    : {
        mailboxID: row.mailbox_id,
        foundOrigins: origins.parse(JSON.parse(row.found_origins)),
      };
}

// Whether you connected another mailbox after the time.
export async function readHasSwitchedSince(
  tx: Pick<MailboxTx, 'db'>,
  mailboxID: string,
  sinceMs: number,
): Promise<boolean> {
  const row = await tx.db
    .selectFrom('mail_mailboxes')
    .select('mailbox_id')
    .where('mailbox_id', '!=', mailboxID)
    .where('connected_at_ms', '>', sinceMs)
    .executeTakeFirst();

  return row !== undefined;
}

export async function readHasMailbox(tx: Pick<MailboxTx, 'db'>): Promise<boolean> {
  const row = await tx.db
    .selectFrom('mail_mailboxes')
    .select('mailbox_id')
    .where('is_connected', '=', 1)
    .executeTakeFirst();

  return row !== undefined;
}

export interface KnownMailbox {
  readonly mailboxID: string;
  readonly address: string;
  readonly startsAtMs: number;
}

// Every mailbox that was ever connected, those that you disconnected included.
export async function readKnownMailboxes(tx: MailboxTx): Promise<readonly KnownMailbox[]> {
  const rows = await tx.db.selectFrom('mail_mailboxes').selectAll().orderBy('since_seq').execute();

  const known: KnownMailbox[] = [];

  for (const row of rows) {
    known.push({
      mailboxID: row.mailbox_id,
      address: await readAddress(tx, row.event_id),
      startsAtMs: row.starts_at_ms,
    });
  }

  return known;
}

async function readAddress(tx: Pick<MailboxTx, 'readPayload'>, eventID: string): Promise<string> {
  const opened = await tx.readPayload(eventID);

  if (opened.kind !== 'present') {
    throw new Error("nixie can't read the address of a mailbox");
  }

  return parseMailEvent.connectedPayload(opened.payload).address;
}
