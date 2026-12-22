import type { Projection } from '@heynixie/kernel';
import { z } from 'zod';
import { QUIET_KINDS } from '../constants.ts';
import type { ChatTables } from '../types.ts';

const ARMED = z.object({ timerKey: z.string() });

// The timer that each wait for a quiet conversation has now. An event names its wait as its subject,
// and holds no words.
export const QUIET_PROJECTION: Projection<ChatTables> = {
  name: 'quiet',
  version: '1',
  kinds: Object.values(QUIET_KINDS),
  reset: async (db) => {
    await db.deleteFrom('conversation_quiet').execute();
  },
  apply: async (db, event) => {
    const waitID = event.subject.id;

    if (event.kind === QUIET_KINDS.cleared) {
      await db.deleteFrom('conversation_quiet').where('wait_id', '=', waitID).execute();

      return;
    }

    const row = { timer_key: ARMED.parse(event.clear).timerKey };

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
