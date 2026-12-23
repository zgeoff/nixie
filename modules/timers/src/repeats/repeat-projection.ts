import type { Projection } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import { match } from 'ts-pattern';
import { repeatEventKinds } from '../constants.ts';
import type { TimersTables } from '../types.ts';
import { parseRepeatClear } from './parse-repeat-clear.ts';
import type { RepeatClear } from './parse-repeat-clear.ts';
import { parseRepeatContent } from './parse-repeat-content.ts';

export const repeatProjection: Projection<TimersTables> = {
  name: 'repeats',
  version: 2,
  kinds: Object.values(repeatEventKinds),
  reset: async (db) => {
    await db.deleteFrom('timers_repeats').execute();
  },
  apply: async (db, event) => {
    const key = event.subject.id;

    await match(parseRepeatClear(event.kind, event.clear))
      .with({ kind: repeatEventKinds.ended }, () =>
        db.deleteFrom('timers_repeats').where('key', '=', key).execute(),
      )
      .with({ kind: repeatEventKinds.armed }, (armed) => applyArmed(db, key, armed.clear))
      .with({ kind: repeatEventKinds.set }, (set) => applySet(db, event, set.clear))
      .exhaustive();
  },
  forget: async (db, event) => {
    await db.deleteFrom('timers_repeats').where('set_event_id', '=', event.eventID).execute();
  },
};

type RepeatDb = Transaction<TimersTables>;

type ArmedClear = Extract<RepeatClear, { readonly kind: typeof repeatEventKinds.armed }>['clear'];

async function applyArmed(db: RepeatDb, key: string, armed: ArmedClear): Promise<void> {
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
}

type ProjectedEvent = Parameters<Projection<TimersTables>['apply']>[1];

type SetClear = Extract<RepeatClear, { readonly kind: typeof repeatEventKinds.set }>['clear'];

async function applySet(db: RepeatDb, event: ProjectedEvent, set: SetClear): Promise<void> {
  // The table keeps no schedule. One that can't be read stops the start here, where the user is told,
  // since each time of the repeat would fail later.
  parseRepeatContent(event.data);

  const copies = event.references.find((reference) => reference.role === 'copies')?.target;

  const row = {
    key: event.subject.id,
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
}
