import { parseStored } from '@heynixie/kernel';
import type { Projection } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { CODING_KINDS } from '../constants.ts';
import { CODING_CLEARS } from '../record/coding-clears.ts';
import type { CodingTables } from '../types.ts';

const KINDS = [CODING_KINDS.happened, CODING_KINDS.lost, CODING_KINDS.told] as const;

// What each session did, by session and in log order, with whether its thread heard of it.
export const historyProjection: Projection<CodingTables> = {
  name: 'history',
  version: 1,
  kinds: KINDS,
  reset: async (db) => {
    await db.deleteFrom('coding_history').execute();
  },
  apply: async (db, event) => {
    const row = { event_id: event.eventID, seq: event.seq, session_id: event.subject.id };

    await match(event.kind)
      .with(CODING_KINDS.happened, async (kind) => {
        const clear = parseStored(kind, CODING_CLEARS[kind], event.clear);

        await db
          .insertInto('coding_history')
          .values({
            ...row,
            kind: clear.what,
            at_ms: clear.atMs,
            event_key: clear.eventKey,
            message_ref: clear.messageRef,
            telling: clear.isHeard ? 'due' : 'quiet',
            wakes: clear.wakes ? 1 : 0,
          })
          .execute();
      })
      .with(CODING_KINDS.lost, async () => {
        await db
          .insertInto('coding_history')
          .values({
            ...row,
            kind: 'lost',
            at_ms: event.atMs,
            event_key: null,
            message_ref: null,
            telling: 'due',
            wakes: 1,
          })
          .execute();
      })
      .with(CODING_KINDS.told, async (kind) => {
        const clear = parseStored(kind, CODING_CLEARS[kind], event.clear);

        await db
          .updateTable('coding_history')
          .set({ telling: 'told' })
          .where('event_id', '=', clear.eventID)
          .execute();
      })
      .otherwise(() => Promise.resolve());
  },
  forget: async (db, event) => {
    await db.deleteFrom('coding_history').where('session_id', '=', event.subject.id).execute();
  },
};
