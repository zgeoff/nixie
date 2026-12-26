import { parseStored } from '@heynixie/kernel';
import type { Projection } from '@heynixie/kernel';
import { z } from 'zod';
import type { GoogleTables } from '../../types.ts';
import { MAIL_KINDS } from '../constants.ts';

const queuedClear = z.object({ accountID: z.string().min(1) });
const sentClear = z.object({ threadDigest: z.string().min(1) });

const polledClear = z.object({
  place: z.string().min(1),

  // The seq of the latest sent mail whose thread the poll has read by now.
  sentSeq: z.int(),
});

// Each mail that nixie sends, and how far the poll is in each mailbox.
export const mailProjection: Projection<GoogleTables> = {
  name: 'mail',
  version: 1,
  kinds: Object.values(MAIL_KINDS),
  reset: async (db) => {
    await db.deleteFrom('google_sent').execute();
    await db.deleteFrom('google_places').execute();
  },
  apply: async (db, event) => {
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

      await db
        .updateTable('google_sent')
        .set({
          thread_digest: sent.threadDigest,
          event_id: event.eventID,
          seq: event.seq,

          // A poll may have passed its queued event.
          is_read: 0,
        })
        .where('message_id', '=', event.subject.id)
        .execute();

      return;
    }

    const polled = parseStored(event.kind, polledClear, event.clear);
    const latest = { place: polled.place, polled_at_ms: event.atMs };

    await db
      .insertInto('google_places')
      .values({ ...latest, account_id: event.subject.id })
      .onConflict((conflict) => conflict.column('account_id').doUpdateSet(latest))
      .execute();

    await db
      .updateTable('google_sent')
      .set({ is_read: 1 })
      .where('account_id', '=', event.subject.id)
      .where('seq', '<=', polled.sentSeq)
      .execute();
  },

  // A mail whose words went keeps its row, so an answer to it still wakes whoever waits.
  forget: async (db, event) => {
    await (event.kind === MAIL_KINDS.polled
      ? db.deleteFrom('google_places').where('account_id', '=', event.subject.id).execute()
      : db
          .updateTable('google_sent')
          .set({ event_id: null })
          .where('message_id', '=', event.subject.id)
          .execute());
  },
};
