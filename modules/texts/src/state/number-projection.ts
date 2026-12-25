import type { Projection } from '@heynixie/kernel';
import { NUMBER_KINDS } from '../constants.ts';
import type { TextsTables } from '../types.ts';
import { parseConnectedClear } from './parse-connected-clear.ts';
import { parsePolledClear } from './parse-polled-clear.ts';

// The one number that is connected, and how far the poll has read. The number that is connected again
// keeps its place, so nothing that came meanwhile is missed.
export const numberProjection: Projection<TextsTables> = {
  name: 'number',
  version: 1,
  kinds: Object.values(NUMBER_KINDS),
  reset: async (db) => {
    await db.deleteFrom('texts_number').execute();
  },
  apply: async (db, event) => {
    const numberID = event.subject.id;

    if (event.kind === NUMBER_KINDS.disconnected) {
      await db.deleteFrom('texts_number').where('number_id', '=', numberID).execute();

      return;
    }

    if (event.kind === NUMBER_KINDS.polled) {
      await db
        .updateTable('texts_number')
        .set({ place_ms: parsePolledClear(event.clear).placeMs })
        .where('number_id', '=', numberID)
        .execute();

      return;
    }

    const clear = parseConnectedClear(event.clear);

    const latest = {
      event_id: event.eventID,
      secret_ref: clear.secretRef,
      connected_by: clear.actionID,
    };

    await db
      .insertInto('texts_number')
      .values({
        ...latest,
        number_id: numberID,
        since_seq: event.seq,
        starts_at_ms: clear.startsAtMs,
        place_ms: clear.startsAtMs,
      })
      .onConflict((conflict) => conflict.column('number_id').doUpdateSet(latest))
      .execute();
  },

  // Nothing forgets a number: you disconnect it.
  forget: () => Promise.resolve(),
};
