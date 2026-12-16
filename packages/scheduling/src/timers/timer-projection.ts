import type { JsonObject, ProjectedEvent, Projection, Sql } from '@heynixie/core';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { schedulingEventKinds } from '../constants.ts';
import { readTimer } from './read-timer.ts';

// Reads only the event and the timer table, so a rebuild from the log gives the same rows. Every
// change after the set names the set event it applies to, so a late event for a replaced timer
// changes nothing.
export const timerProjection: Projection = {
  owner: 'scheduling',
  name: 'timers',
  version: '1',
  kinds: Object.values(schedulingEventKinds),

  reset: (sql) => {
    sql.run('DELETE FROM scheduling_timers');
  },

  apply: (sql, event) => {
    match(event.kind)
      .with(schedulingEventKinds.set, () => applySet(sql, event))
      .with(schedulingEventKinds.cancelled, () => applyCancelled(sql, event.data))
      .with(schedulingEventKinds.deferred, schedulingEventKinds.failed, () =>
        applyRetry(sql, event.data),
      )
      .with(schedulingEventKinds.fired, () => applyFired(sql, event.data))
      .otherwise((kind) => {
        throw new Error(`the timer projection got an event it does not list: ${kind}`);
      });
  },

  forget: (sql, event) => {
    sql.run('DELETE FROM scheduling_timers WHERE set_event_id = ?', event.eventID);
  },
};

function applySet(sql: Sql, event: ProjectedEvent): void {
  const key = readString(event.data, 'key');

  if (readTimer(sql, key)?.state === 'fired') {
    return;
  }

  const payload = event.data['payload'];

  invariant(
    typeof payload === 'object' && payload !== null && !Array.isArray(payload),
    `scheduling.set ${event.eventID} has no payload object`,
  );

  const dueAtMs = readNumber(event.data, 'dueAtMs');

  sql.run(
    `INSERT INTO scheduling_timers (key, topic, set_event_id, due_at_ms, next_try_at_ms, attempts, payload, state)
     VALUES (?, ?, ?, ?, ?, 0, ?, 'pending')
     ON CONFLICT (key) DO UPDATE SET
       topic = excluded.topic, set_event_id = excluded.set_event_id, due_at_ms = excluded.due_at_ms,
       next_try_at_ms = excluded.next_try_at_ms, attempts = 0, payload = excluded.payload, state = 'pending'`,
    key,
    readString(event.data, 'topic'),
    event.eventID,
    dueAtMs,
    dueAtMs,
    JSON.stringify(payload),
  );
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

function applyCancelled(sql: Sql, data: JsonObject): void {
  sql.run(
    "DELETE FROM scheduling_timers WHERE key = ? AND set_event_id = ? AND state = 'pending'",
    readString(data, 'key'),
    readString(data, 'setEventID'),
  );
}

function applyRetry(sql: Sql, data: JsonObject): void {
  sql.run(
    "UPDATE scheduling_timers SET attempts = ?, next_try_at_ms = ? WHERE key = ? AND set_event_id = ? AND state = 'pending'",
    readNumber(data, 'attempt'),
    readNumber(data, 'retryAtMs'),
    readString(data, 'key'),
    readString(data, 'setEventID'),
  );
}

function applyFired(sql: Sql, data: JsonObject): void {
  sql.run(
    "UPDATE scheduling_timers SET attempts = ?, payload = NULL, state = 'fired' WHERE key = ? AND set_event_id = ? AND state = 'pending'",
    readNumber(data, 'attempt'),
    readString(data, 'key'),
    readString(data, 'setEventID'),
  );
}
