import type { Projection } from '@heynixie/kernel';
import { z } from 'zod';
import { WAIT_KINDS } from '../constants.ts';
import type { ThreadsTables } from '../types.ts';

const setSchema = z.object({
  feature: z.string(),
  key: z.string(),
  on: z.string(),
  callerKind: z.string(),
  sinceMs: z.int(),
  untilMs: z.int().nullable(),
  windowMs: z.int(),
});

const wokeSchema = z.object({ atMs: z.int() });

// The waits that stand. What one asks for stays sealed in its event, because it can hold an address.
export const WAITS_PROJECTION: Projection<ThreadsTables> = {
  name: 'waits',
  version: '1',
  kinds: Object.values(WAIT_KINDS),
  reset: async (db) => {
    await db.deleteFrom('threads_waits').execute();
  },
  apply: async (db, event) => {
    const waitID = event.subject.id;

    if (event.kind === WAIT_KINDS.ended) {
      await db.deleteFrom('threads_waits').where('wait_id', '=', waitID).execute();

      return;
    }

    if (event.kind === WAIT_KINDS.woke) {
      await db
        .updateTable('threads_waits')
        .set({ last_wake_at_ms: wokeSchema.parse(event.clear).atMs })
        .where('wait_id', '=', waitID)
        .execute();

      return;
    }

    const wait = setSchema.parse(event.clear);

    const row = {
      event_id: event.eventID,
      feature: wait.feature,
      key: wait.key,
      trigger_name: wait.on,
      caller_kind: wait.callerKind,
      since_ms: wait.sinceMs,
      until_ms: wait.untilMs,
      window_ms: wait.windowMs,
    };

    await db
      .insertInto('threads_waits')
      .values({ wait_id: waitID, ...row, last_wake_at_ms: null })
      .onConflict((conflict) => conflict.column('wait_id').doUpdateSet(row))
      .execute();
  },
  forget: async (db, event) => {
    await db.deleteFrom('threads_waits').where('event_id', '=', event.eventID).execute();
  },
};
