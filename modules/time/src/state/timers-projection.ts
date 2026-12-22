import type { Projection } from '@heynixie/kernel';
import { z } from 'zod';
import { TIMER_KINDS } from '../constants.ts';
import type { TimeTables } from '../types.ts';

const ARMED = z.object({ name: z.enum(['at', 'repeats']), timerKey: z.string() });

// The timer that each wait has now. An event names its wait as its subject, and holds no words.
export const TIMERS_PROJECTION: Projection<TimeTables> = {
  name: 'timers',
  version: '1',
  kinds: Object.values(TIMER_KINDS),
  reset: async (db) => {
    await db.deleteFrom('time_timers').execute();
  },
  apply: async (db, event) => {
    const waitID = event.subject.id;

    if (event.kind === TIMER_KINDS.cleared) {
      await db.deleteFrom('time_timers').where('wait_id', '=', waitID).execute();

      return;
    }

    const armed = ARMED.parse(event.clear);
    const row = { name: armed.name, timer_key: armed.timerKey };

    await db
      .insertInto('time_timers')
      .values({ wait_id: waitID, ...row })
      .onConflict((conflict) => conflict.column('wait_id').doUpdateSet(row))
      .execute();
  },
  forget: async (db, event) => {
    await db.deleteFrom('time_timers').where('wait_id', '=', event.subject.id).execute();
  },
};
