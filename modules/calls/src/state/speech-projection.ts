import { parseStored } from '@heynixie/kernel';
import type { Projection } from '@heynixie/kernel';
import { z } from 'zod';
import { KEY_CHANGED } from '../constants.ts';
import type { CallsTables } from '../types.ts';

const keyChanged = z.object({
  key: z.object({ ref: z.string(), actionID: z.string() }).nullable(),
});

// The key that is kept, and the action that brought it. Its row holds no words of the user.
export const SPEECH_PROJECTION: Projection<CallsTables> = {
  name: 'speech',
  version: 2,
  kinds: [KEY_CHANGED],
  reset: async (db) => {
    await db.deleteFrom('calls_speech').execute();
  },
  apply: async (db, event) => {
    const key = parseStored(KEY_CHANGED, keyChanged, event.clear).key;

    await db.deleteFrom('calls_speech').execute();

    if (key !== null) {
      await db
        .insertInto('calls_speech')
        .values({
          id: 1,
          subject_id: event.subject.id,
          key_ref: key.ref,
          event_id: event.eventID,
          action_id: key.actionID,
        })
        .execute();
    }
  },
  forget: () => Promise.resolve(),
};
