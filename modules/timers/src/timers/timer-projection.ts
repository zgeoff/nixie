import type { Projection } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import { match } from 'ts-pattern';
import { timerEventKinds } from '../constants.ts';
import type {
  TimerCancelledPayload,
  TimerDeferredPayload,
  TimerFailedPayload,
  TimerFiredPayload,
  TimerSetPayload,
  TimersTables,
} from '../types.ts';
import { formatSubjects } from './format-subjects.ts';
import { parseFiredClear } from './parse-fired-clear.ts';
import { parseTimerEvent } from './parse-timer-event.ts';
import { readTimer } from './read-timer.ts';

// Reads only the event and the timer table. Every change after the set names the set event it
// applies to. Erasing any event drops the timer set at or before it, so a rebuild, which forgets
// that event at its place in the log, leaves the same rows as the live erasure.
export const timerProjection: Projection<TimersTables> = {
  name: 'timers',
  version: 5,
  kinds: Object.values(timerEventKinds),

  reset: async (db) => {
    await db.deleteFrom('timers_timers').execute();
    await db.deleteFrom('timers_passed').execute();
  },

  apply: async (db, event) => {
    await match(parseTimerEvent(event.kind, event.data))
      .with({ kind: timerEventKinds.set }, (set) => applySet(db, event, set.payload))
      .with({ kind: timerEventKinds.cancelled }, (ended) => applyCancelled(db, ended.payload))
      .with({ kind: timerEventKinds.deferred }, { kind: timerEventKinds.failed }, (tried) =>
        applyRetry(db, tried.payload),
      )
      .with({ kind: timerEventKinds.fired }, (ended) => applyFired(db, event, ended.payload))
      .exhaustive();
  },

  forget: async (db, event) => {
    await db
      .deleteFrom('timers_timers')
      .where('key', '=', event.subject.id)
      .where('set_seq', '<=', event.seq)
      .execute();

    await db.deleteFrom('timers_passed').where('event_id', '=', event.eventID).execute();
  },
};

type TimerDb = Transaction<TimersTables>;

type ProjectedEvent = Parameters<Projection<TimersTables>['apply']>[1];

async function applySet(db: TimerDb, event: ProjectedEvent, set: TimerSetPayload): Promise<void> {
  const key = set.key;

  const existing = await readTimer(db, key);

  if (existing?.state === 'fired') {
    return;
  }

  const row = {
    key,
    topic: set.topic,
    set_event_id: event.eventID,
    set_seq: event.seq,
    due_at_ms: set.dueAtMs,
    next_try_at_ms: set.dueAtMs,
    attempts: 0,
    state: 'pending' as const,
    subjects: formatSubjects(event.references),
  };

  await db
    .insertInto('timers_timers')
    .values(row)
    .onConflict((conflict) => conflict.column('key').doUpdateSet(row))
    .execute();
}

async function applyCancelled(db: TimerDb, cancelled: TimerCancelledPayload): Promise<void> {
  await db
    .deleteFrom('timers_timers')
    .where('key', '=', cancelled.key)
    .where('set_event_id', '=', cancelled.setEventID)
    .where('state', '=', 'pending')
    .execute();
}

async function applyRetry(
  db: TimerDb,
  tried: TimerDeferredPayload | TimerFailedPayload,
): Promise<void> {
  await db
    .updateTable('timers_timers')
    .set({ attempts: tried.attempt, next_try_at_ms: tried.retryAtMs })
    .where('key', '=', tried.key)
    .where('set_event_id', '=', tried.setEventID)
    .where('state', '=', 'pending')
    .execute();
}

async function applyFired(
  db: TimerDb,
  event: ProjectedEvent,
  fired: TimerFiredPayload,
): Promise<void> {
  const passed = parseFiredClear(event.clear).passed;

  if (passed !== null) {
    await db
      .insertInto('timers_passed')
      .values({
        event_id: event.eventID,
        topic: passed.topic,
        key: passed.key,
        due_at_ms: passed.dueAtMs,
        came_at_ms: passed.cameAtMs,
        missed: passed.missed,
        reason: passed.reason,
      })
      .execute();
  }

  await db
    .updateTable('timers_timers')
    .set({ attempts: fired.attempt, state: 'fired' })
    .where('key', '=', fired.key)
    .where('set_event_id', '=', fired.setEventID)
    .where('state', '=', 'pending')
    .execute();
}
