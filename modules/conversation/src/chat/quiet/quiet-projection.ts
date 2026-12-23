import type { Projection } from '@heynixie/kernel';
import { QUIET_KINDS } from '../constants.ts';
import type { ChatTables } from '../types.ts';
import { parseQuietClear } from './parse-quiet-clear.ts';

// The timer that each wait for a quiet conversation has now. An event names its wait as its subject,
// and holds no words.
export const QUIET_PROJECTION: Projection<ChatTables> = {
  name: 'quiet',
  version: 2,
  kinds: Object.values(QUIET_KINDS),
  reset: async (db) => {
    await db.deleteFrom('conversation_quiet').execute();
  },
  apply: async (db, event) => {
    const waitID = event.subject.id;
    const parsed = parseQuietClear(event.kind, event.clear);

    if (parsed.kind === QUIET_KINDS.cleared) {
      await db.deleteFrom('conversation_quiet').where('wait_id', '=', waitID).execute();

      return;
    }

    const row = { timer_key: parsed.clear.timerKey };

    await db
      .insertInto('conversation_quiet')
      .values({ wait_id: waitID, ...row })
      .onConflict((conflict) => conflict.column('wait_id').doUpdateSet(row))
      .execute();
  },
  forget: async (db, event) => {
    await db.deleteFrom('conversation_quiet').where('wait_id', '=', event.subject.id).execute();
  },
};
