import { parseStored } from '@heynixie/kernel';
import type { EventEnvelope, Projection } from '@heynixie/kernel';
import { z } from 'zod';
import type { GoogleTables } from '../../types.ts';
import { MAIL_KINDS } from '../constants.ts';

// Each mail that nixie sends, and how far the poll is in each mailbox.
export const mailProjection: Projection<GoogleTables> = {
  name: 'mail',
  version: 2,
  kinds: Object.values(MAIL_KINDS),
  reset: async (db) => {
    await db.deleteFrom('google_sent').execute();
    await db.deleteFrom('google_places').execute();
  },
  apply: (db, event) => writeMail(db, event, event.data),
  forget: async (db, event, isReplaying) => {
    if (isReplaying === true) {
      await writeMail(db, event, undefined);
    } else if (event.kind === MAIL_KINDS.polled) {
      await db.deleteFrom('google_places').where('account_id', '=', event.subject.id).execute();
    } else if (event.kind === MAIL_KINDS.sent) {
      await db
        .updateTable('google_sent')
        .set({ event_id: null })
        .where('event_id', '=', event.eventID)
        .execute();
    }
  },
};

const queuedClear = z.object({ accountID: z.string().min(1) });
const receiptPayload = z.object({ threadGoogleID: z.string().min(1).optional() });

const sentClear = z.object({
  threadDigest: z.string().min(1),

  // An account receipt names the message whose replies the poll must catch.
  messageID: z.string().min(1).optional(),
});

const polledClear = z.object({
  place: z.string().min(1),

  // The seq of the latest sent mail whose thread the poll has read by now.
  sentSeq: z.int(),
});

// The clear queue, thread digest and poll progress still serve waits after the words have gone.
async function writeMail(
  db: Parameters<Projection<GoogleTables>['forget']>[0],
  event: EventEnvelope,
  payload: unknown,
): Promise<void> {
  const isErased = payload === undefined;

  if (event.kind === MAIL_KINDS.queued) {
    const queued = parseStored(event.kind, queuedClear, event.clear);

    await db
      .insertInto('google_sent')
      .values({
        message_id: event.subject.id,
        account_id: queued.accountID,
        thread_digest: null,
        event_id: null,
        seq: event.seq,
        is_read: 0,
      })
      .execute();

    return;
  }

  if (event.kind === MAIL_KINDS.sent) {
    const sent = parseStored(event.kind, sentClear, event.clear);

    const hasThread =
      !isErased &&
      (sent.messageID === undefined ||
        parseStored(event.kind, receiptPayload, payload).threadGoogleID !== undefined);

    await db
      .updateTable('google_sent')
      .set({
        thread_digest: sent.threadDigest,
        event_id: hasThread ? event.eventID : null,
        seq: event.seq,

        // A poll may have passed its queued event.
        is_read: 0,
      })
      .where('message_id', '=', sent.messageID ?? event.subject.id)
      .execute();

    return;
  }

  const polled = parseStored(event.kind, polledClear, event.clear);
  const latest = { place: polled.place, polled_at_ms: event.atMs };

  if (isErased) {
    await db.deleteFrom('google_places').where('account_id', '=', event.subject.id).execute();
  } else {
    await db
      .insertInto('google_places')
      .values({ ...latest, account_id: event.subject.id })
      .onConflict((conflict) => conflict.column('account_id').doUpdateSet(latest))
      .execute();
  }

  await db
    .updateTable('google_sent')
    .set({ is_read: 1 })
    .where('account_id', '=', event.subject.id)
    .where('seq', '<=', polled.sentSeq)
    .execute();
}
