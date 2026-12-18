import type { Projection } from '@heynixie/kernel';
import { z } from 'zod';
import { repeatEventKinds } from '../constants.ts';
import type { SchedulingTables } from '../types.ts';

const setSchema = z.object({ topic: z.string(), afterMs: z.int() });

const armedSchema = z.object({
  afterMs: z.int(),
  slotMs: z.int().nullable(),
  timerKey: z.string().nullable(),
  zone: z.string().nullable(),
  isPostponed: z.boolean(),
});

export const repeatProjection: Projection<SchedulingTables> = {
  name: 'repeats',
  version: '1',
  kinds: Object.values(repeatEventKinds),
  reset: async (db) => {
    await db.deleteFrom('scheduling_repeats').execute();
  },
  apply: async (db, event) => {
    const key = event.subject.id;

    if (event.kind === repeatEventKinds.ended) {
      await db.deleteFrom('scheduling_repeats').where('key', '=', key).execute();

      return;
    }

    if (event.kind === repeatEventKinds.armed) {
      const armed = armedSchema.parse(event.clear);

      await db
        .updateTable('scheduling_repeats')
        .set({
          after_ms: armed.afterMs,
          slot_ms: armed.slotMs,
          timer_key: armed.timerKey,
          zone: armed.zone,
          is_postponed: armed.isPostponed ? 1 : 0,
        })
        .where('key', '=', key)
        .execute();

      return;
    }

    const set = setSchema.parse(event.clear);
    const copies = event.references.find((reference) => reference.role === 'copies')?.target;

    const row = {
      key,
      topic: set.topic,
      set_event_id: event.eventID,
      after_ms: set.afterMs,
      slot_ms: null,
      timer_key: null,
      is_postponed: 0 as const,
      zone: null,
      copies_type: copies?.type ?? null,
      copies_id: copies?.id ?? null,
    };

    await db
      .insertInto('scheduling_repeats')
      .values(row)
      .onConflict((conflict) => conflict.column('key').doUpdateSet(row))
      .execute();
  },
  forget: async (db, event) => {
    await db.deleteFrom('scheduling_repeats').where('set_event_id', '=', event.eventID).execute();
  },
};
