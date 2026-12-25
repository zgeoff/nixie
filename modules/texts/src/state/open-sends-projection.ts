import { parseStored } from '@heynixie/kernel';
import type { Projection } from '@heynixie/kernel';
import { z } from 'zod';
import { SEND_KINDS } from '../constants.ts';
import type { TextsTables } from '../types.ts';

const beganClear = z.object({ actionID: z.string().min(1), digest: z.string().min(1) });

// The sends that began and that nobody has settled.
export const openSendsProjection: Projection<TextsTables> = {
  name: 'open-sends',
  version: 1,
  kinds: Object.values(SEND_KINDS),
  reset: async (db) => {
    await db.deleteFrom('texts_open_sends').execute();
  },
  apply: async (db, event) => {
    if (event.kind === SEND_KINDS.ended) {
      await db.deleteFrom('texts_open_sends').where('send_id', '=', event.subject.id).execute();

      return;
    }

    const began = parseStored(event.kind, beganClear, event.clear);

    await db
      .insertInto('texts_open_sends')
      .values({ send_id: event.subject.id, action_id: began.actionID, digest: began.digest })
      .execute();
  },
  forget: async (db, event) => {
    await db.deleteFrom('texts_open_sends').where('send_id', '=', event.subject.id).execute();
  },
};
