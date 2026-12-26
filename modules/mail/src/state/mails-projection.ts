import type { EventEnvelope, Projection } from '@heynixie/kernel';
import { MAIL_KINDS } from '../constants.ts';
import type { MailState, MailTables } from '../types.ts';
import { parseMailEvent } from './parse-mail-event.ts';

// Every mail that came or was to go. A forgotten one keeps the service's ID and the digest of its
// Message-ID, so no poll brings it back and an answer still finds its thread.
export const mailsProjection: Projection<MailTables> = {
  name: 'mails',
  version: 1,
  kinds: Object.values(MAIL_KINDS),
  reset: async (db) => {
    await db.deleteFrom('mail_mails').execute();
  },
  apply: (db, event) => writeEvent(db, event, event.eventID),
  forget: (db, event) => writeEvent(db, event, null),
};

type ProjectionDB = Parameters<Projection<MailTables>['forget']>[0];

// eventID is null for an erased event, whose words are gone.
async function writeEvent(
  db: ProjectionDB,
  event: EventEnvelope,
  eventID: string | null,
): Promise<void> {
  if (event.kind === MAIL_KINDS.threadStarted) {
    return;
  }

  if (event.kind === MAIL_KINDS.received || event.kind === MAIL_KINDS.queued) {
    await writeMail(db, event, eventID);

    return;
  }

  await db
    .updateTable('mail_mails')
    .set(pickChange(event))
    .where('mail_id', '=', event.subject.id)
    .execute();
}

async function writeMail(
  db: ProjectionDB,
  event: EventEnvelope,
  eventID: string | null,
): Promise<void> {
  const isReceived = event.kind === MAIL_KINDS.received;

  const mail = isReceived
    ? parseMailEvent.receivedClear(event.clear)
    : { ...parseMailEvent.queuedClear(event.clear), hostID: null };

  await db
    .insertInto('mail_mails')
    .values({
      mail_id: event.subject.id,
      thread_id: mail.threadID,
      mailbox_id: mail.mailboxID,
      seq: event.seq,
      at_ms: mail.atMs,
      state: isReceived ? 'received' : 'queued',
      host_id: mail.hostID,
      message_digest: mail.messageDigest,
      is_unread: isReceived ? 1 : 0,
      event_id: eventID,
    })
    .onConflict((conflict) => conflict.column('mail_id').doUpdateSet({ event_id: eventID }))
    .execute();
}

function pickChange(
  event: EventEnvelope,
): { is_unread: number } | { state: MailState; host_id?: string | null } {
  if (event.kind === MAIL_KINDS.opened) {
    return { is_unread: 0 };
  }

  if (event.kind === MAIL_KINDS.sent) {
    return { state: 'sent', host_id: parseMailEvent.sentClear(event.clear).hostID };
  }

  return { state: parseMailEvent.failedClear(event.clear).mayHaveGone ? 'unsure' : 'failed' };
}
