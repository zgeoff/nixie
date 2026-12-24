import type { Projection } from '@heynixie/kernel';
import { THREAD_KINDS } from '../constants.ts';
import { parseThreadClear } from '../state/parse-thread-clear.ts';
import type { ThreadsTables } from '../types.ts';
import { parseMessageZone } from './parse-message-zone.ts';

// The zone of each message of the user's that carries one, on any thread. A table holds it because an
// action that opened the message would name it as a source, and a forget of the message would then
// erase the result of every action that read a local time.
export const ZONES_PROJECTION: Projection<ThreadsTables> = {
  name: 'zones',
  version: 1,
  kinds: [THREAD_KINDS.delivered],
  reset: async (db) => {
    await db.deleteFrom('threads_zones').execute();
  },
  apply: async (db, event) => {
    const parsed = parseThreadClear(event.kind, event.clear);
    const zone = parseMessageZone(event.data);

    if (parsed.kind !== THREAD_KINDS.delivered || parsed.clear.from.kind !== 'user') {
      return;
    }

    if (zone !== null) {
      await db
        .insertInto('threads_zones')
        .values({ seq: event.seq, event_id: event.eventID, zone })
        .execute();
    }
  },
  forget: async (db, event) => {
    await db.deleteFrom('threads_zones').where('event_id', '=', event.eventID).execute();
  },
};
