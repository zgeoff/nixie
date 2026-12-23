import type { Projection } from '@heynixie/kernel';
import { TIMER_KINDS } from '../constants.ts';
import type { TimeTables } from '../types.ts';
import { parseTimerClear } from './parse-timer-clear.ts';

// The timer that each wait has now. An event names its wait as its subject, and holds no words.
export const TIMERS_PROJECTION: Projection<TimeTables> = {
  name: 'timers',
  version: 2,
  kinds: Object.values(TIMER_KINDS),
  reset: async (db) => {
    await db.deleteFrom('time_timers').execute();
  },
  apply: async (db, event) => {
    const waitID = event.subject.id;
    const parsed = parseTimerClear(event.kind, event.clear);

    if (parsed.kind === TIMER_KINDS.cleared) {
      await db.deleteFrom('time_timers').where('wait_id', '=', waitID).execute();

      return;
    }

    const row = { name: parsed.clear.name, timer_key: parsed.clear.timerKey };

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
