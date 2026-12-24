import { parseStored } from '@heynixie/kernel';
import type { Projection } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import type { ModelsTables } from '../types.ts';
import { COPY_KINDS } from './constants.ts';

const KEPT = z.object({ threadID: z.string(), bytes: z.int() });
const UNKEPT = { thread_id: null, bytes: null, event_id: null, kept_at_ms: null };

export const COPIES_PROJECTION: Projection<ModelsTables> = {
  name: 'copies',
  version: 1,
  kinds: Object.values(COPY_KINDS),
  reset: async (db) => {
    await db.deleteFrom('models_copies').execute();
  },
  apply: async (db, event) => {
    const requestID = event.subject.id;

    await match(event.kind)
      .with(COPY_KINDS.staged, async () => {
        await db
          .insertInto('models_copies')
          .values({ request_id: requestID, state: 'staged', ...UNKEPT })
          .execute();
      })
      .with(COPY_KINDS.kept, async () => {
        const kept = parseStored(event.kind, KEPT, event.clear);

        await db
          .updateTable('models_copies')
          .set({
            state: 'kept',
            thread_id: kept.threadID,
            bytes: kept.bytes,
            event_id: event.eventID,
            kept_at_ms: event.atMs,
          })
          .where('request_id', '=', requestID)
          .execute();
      })
      .with(COPY_KINDS.dropped, async () => {
        await db
          .updateTable('models_copies')
          .set({ state: 'dropped', ...UNKEPT })
          .where('request_id', '=', requestID)
          .execute();
      })
      .with(COPY_KINDS.removed, async () => {
        await db.deleteFrom('models_copies').where('request_id', '=', requestID).execute();
      })
      .otherwise(() => Promise.resolve());
  },

  // The key went with the event, so nothing opens the bytes any more. They are removed next.
  forget: async (db, event) => {
    if (event.kind === COPY_KINDS.kept) {
      await db
        .updateTable('models_copies')
        .set({ state: 'dropped', ...UNKEPT })
        .where('request_id', '=', event.subject.id)
        .execute();
    }
  },
};
