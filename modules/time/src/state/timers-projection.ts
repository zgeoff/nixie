import type { Projection } from '@heynixie/kernel';
import { match } from 'ts-pattern';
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

    await match(parseTimerClear(event.kind, event.clear))
      .with({ kind: TIMER_KINDS.cleared }, () =>
        db.deleteFrom('time_timers').where('wait_id', '=', waitID).execute(),
      )
      .with({ kind: TIMER_KINDS.armed }, (armed) => {
        const row = { name: armed.clear.name, timer_key: armed.clear.timerKey };

        return db
          .insertInto('time_timers')
          .values({ wait_id: waitID, ...row })
          .onConflict((conflict) => conflict.column('wait_id').doUpdateSet(row))
          .execute();
      })
      .exhaustive();
  },
  forget: async (db, event) => {
    await db.deleteFrom('time_timers').where('wait_id', '=', event.subject.id).execute();
  },
};
