import { parseStored } from '@heynixie/kernel';
import type { Projection } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { LISTENER_KINDS } from '../constants.ts';
import type { RecordingsTables } from '../types.ts';

const connected = z.object({ keyRef: z.string(), actionID: z.string() });

// Whether a key is kept. Its row holds no words of the user, so a forget leaves it.
export const LISTENER_PROJECTION: Projection<RecordingsTables> = {
  name: 'listener',
  version: 2,
  kinds: Object.values(LISTENER_KINDS),
  reset: async (db) => {
    await db.deleteFrom('recordings_listener').execute();
  },
  apply: async (db, event) => {
    await match(event.kind)
      .with(LISTENER_KINDS.connected, async (kind) => {
        const kept = parseStored(kind, connected, event.clear);

        const row = {
          action_id: kept.actionID,
          event_id: event.eventID,
          subject_id: event.subject.id,
          key_ref: kept.keyRef,
        };

        await db
          .insertInto('recordings_listener')
          .values({ id: 1, ...row })
          .onConflict((conflict) => conflict.column('id').doUpdateSet(row))
          .execute();
      })
      .otherwise(async () => {
        await db.deleteFrom('recordings_listener').execute();
      });
  },
  forget: () => Promise.resolve(),
};
