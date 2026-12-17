import type { JsonObject, Projection } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { schedulingEventKinds } from '../constants.ts';
import type { SchedulingTables } from '../types.ts';
import { readTimer } from './read-timer.ts';

// Reads only the event and the timer table. Every change after the set names the set event it
// applies to. Erasing any event drops the timer set at or before it, so a rebuild, which forgets
// that event at its place in the log, leaves the same rows as the live erasure.
export const timerProjection: Projection<SchedulingTables> = {
  name: 'timers',
  version: '3',
  kinds: Object.values(schedulingEventKinds),

  reset: async (db) => {
    await db.deleteFrom('scheduling_timers').execute();
  },

  apply: async (db, event) => {
    await match(event.kind)
      .with(schedulingEventKinds.set, () => applySet(db, event))
      .with(schedulingEventKinds.cancelled, () => applyCancelled(db, event.data))
      .with(schedulingEventKinds.deferred, schedulingEventKinds.failed, () =>
        applyRetry(db, event.data),
      )
      .with(schedulingEventKinds.fired, () => applyFired(db, event.data))
      .otherwise((kind) => {
        throw new Error(`the timer projection got an event it does not list: ${kind}`);
      });
  },

  forget: async (db, event) => {
    await db
      .deleteFrom('scheduling_timers')
      .where('key', '=', event.subject.id)
      .where('set_seq', '<=', event.seq)
      .execute();
  },
};

type TimerDb = Transaction<SchedulingTables>;

type ProjectedEvent = Parameters<Projection<SchedulingTables>['apply']>[1];

async function applySet(db: TimerDb, event: ProjectedEvent): Promise<void> {
  const key = readString(event.data, 'key');

  const existing = await readTimer(db, key);

  if (existing?.state === 'fired') {
    return;
  }

  const dueAtMs = readNumber(event.data, 'dueAtMs');
  const copies = event.references.find((reference) => reference.role === 'copies')?.target;

  const row = {
    key,
    topic: readString(event.data, 'topic'),
    set_event_id: event.eventID,
    set_seq: event.seq,
    due_at_ms: dueAtMs,
    next_try_at_ms: dueAtMs,
    attempts: 0,
    state: 'pending' as const,
    copies_type: copies?.type ?? null,
    copies_id: copies?.id ?? null,
  };

  await db
    .insertInto('scheduling_timers')
    .values(row)
    .onConflict((conflict) => conflict.column('key').doUpdateSet(row))
    .execute();
}

function readString(data: JsonObject, field: string): string {
  const value = data[field];

  invariant(typeof value === 'string', `a scheduling event has no string ${field}`);

  return value;
}

function readNumber(data: JsonObject, field: string): number {
  const value = data[field];

  invariant(
    typeof value === 'number' && Number.isSafeInteger(value),
    `a scheduling event has no whole-number ${field}`,
  );

  return value;
}

async function applyCancelled(db: TimerDb, data: JsonObject): Promise<void> {
  await db
    .deleteFrom('scheduling_timers')
    .where('key', '=', readString(data, 'key'))
    .where('set_event_id', '=', readString(data, 'setEventID'))
    .where('state', '=', 'pending')
    .execute();
}

async function applyRetry(db: TimerDb, data: JsonObject): Promise<void> {
  await db
    .updateTable('scheduling_timers')
    .set({ attempts: readNumber(data, 'attempt'), next_try_at_ms: readNumber(data, 'retryAtMs') })
    .where('key', '=', readString(data, 'key'))
    .where('set_event_id', '=', readString(data, 'setEventID'))
    .where('state', '=', 'pending')
    .execute();
}

async function applyFired(db: TimerDb, data: JsonObject): Promise<void> {
  await db
    .updateTable('scheduling_timers')
    .set({ attempts: readNumber(data, 'attempt'), state: 'fired' })
    .where('key', '=', readString(data, 'key'))
    .where('set_event_id', '=', readString(data, 'setEventID'))
    .where('state', '=', 'pending')
    .execute();
}
