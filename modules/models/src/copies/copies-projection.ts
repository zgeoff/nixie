import type { Projection } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import type { ModelsTables } from '../types.ts';
import { COPY_KINDS } from './constants.ts';
import { parseCopyKeptClear } from './parse-copy-kept-clear.ts';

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
        const kept = parseCopyKeptClear(event.clear);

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
        const dropped = { state: 'dropped' as const, ...UNKEPT };

        // The log may have erased the staging event before a rebuild sees this drop.
        await db
          .insertInto('models_copies')
          .values({ request_id: requestID, ...dropped })
          .onConflict((conflict) => conflict.column('request_id').doUpdateSet(dropped))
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
