import type { Projection } from '@heynixie/kernel';
import { repeatEventKinds } from '../constants.ts';
import type { TimersTables } from '../types.ts';
import { parseRepeatClear } from './parse-repeat-clear.ts';

export const repeatProjection: Projection<TimersTables> = {
  name: 'repeats',
  version: 2,
  kinds: Object.values(repeatEventKinds),
  reset: async (db) => {
    await db.deleteFrom('timers_repeats').execute();
  },
  apply: async (db, event) => {
    const key = event.subject.id;
    const parsed = parseRepeatClear(event.kind, event.clear);

    if (parsed.kind === repeatEventKinds.ended) {
      await db.deleteFrom('timers_repeats').where('key', '=', key).execute();

      return;
    }

    if (parsed.kind === repeatEventKinds.armed) {
      const armed = parsed.clear;

      await db
        .updateTable('timers_repeats')
        .set({
          after_ms: armed.afterMs,
          handled_key: armed.handledKey,
          slot_ms: armed.slotMs,
          timer_key: armed.timerKey,
          zone: armed.zone,
          is_postponed: armed.isPostponed ? 1 : 0,
        })
        .where('key', '=', key)
        .execute();

      return;
    }

    const set = parsed.clear;
    const copies = event.references.find((reference) => reference.role === 'copies')?.target;

    const row = {
      key,
      topic: set.topic,
      set_event_id: event.eventID,
      after_ms: set.afterMs,
      handled_key: null,
      slot_ms: null,
      timer_key: null,
      is_postponed: 0 as const,
      zone: null,
      copies_type: copies?.type ?? null,
      copies_id: copies?.id ?? null,
    };

    await db
      .insertInto('timers_repeats')
      .values(row)
      .onConflict((conflict) => conflict.column('key').doUpdateSet(row))
      .execute();
  },
  forget: async (db, event) => {
    await db.deleteFrom('timers_repeats').where('set_event_id', '=', event.eventID).execute();
  },
};
