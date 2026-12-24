import type { Projection } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { QUIET_KINDS } from '../constants.ts';
import type { ChatTables } from '../types.ts';
import { parseQuietClear } from './parse-quiet-clear.ts';

// The timer that each wait for a quiet conversation has now. An event names its wait as its subject,
// and holds no words.
export const QUIET_PROJECTION: Projection<ChatTables> = {
  name: 'quiet',
  version: 3,
  kinds: Object.values(QUIET_KINDS),
  reset: async (db) => {
    await db.deleteFrom('conversation_quiet').execute();
  },
  apply: async (db, event) => {
    const waitID = event.subject.id;

    await match(parseQuietClear(event.kind, event.clear))
      .with({ kind: QUIET_KINDS.cleared }, () =>
        db.deleteFrom('conversation_quiet').where('wait_id', '=', waitID).execute(),
      )
      .with({ kind: QUIET_KINDS.armed }, (armed) => {
        const row = { timer_key: armed.clear.timerKey, after_ms: armed.clear.afterMs };

        return db
          .insertInto('conversation_quiet')
          .values({ wait_id: waitID, ...row })
          .onConflict((conflict) => conflict.column('wait_id').doUpdateSet(row))
          .execute();
      })
      .exhaustive();
  },
  forget: async (db, event) => {
    await db.deleteFrom('conversation_quiet').where('wait_id', '=', event.subject.id).execute();
  },
};
